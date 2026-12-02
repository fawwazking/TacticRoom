package app

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"math/big"
	"mime"
	"net/http"
	"net/mail"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"
)

type object map[string]json.RawMessage

func parseObject(data []byte, allowed []string, prefix string) (object, error) {
	var m object
	if err := json.Unmarshal(data, &m); err != nil {
		return nil, invalid(prefix, "invalid", "Objek JSON diperlukan.")
	}
	if m == nil {
		return nil, invalid(prefix, "invalid", "Objek JSON diperlukan.")
	}
	for key, raw := range m {
		valid := false
		for _, a := range allowed {
			if a == key {
				valid = true
				break
			}
		}
		p := prefix + "/" + strings.ReplaceAll(strings.ReplaceAll(key, "~", "~0"), "/", "~1")
		if !valid {
			return nil, invalid(p, "unknown_field", "Field tidak dikenal.")
		}
		if bytes.Equal(bytes.TrimSpace(raw), []byte("null")) {
			return nil, invalid(p, "invalid", "Null tidak diizinkan.")
		}
	}
	return m, nil
}
func decodeBody(w http.ResponseWriter, r *http.Request, allowed ...string) (object, error) {
	media, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || media != "application/json" {
		return nil, problem(415, "unsupported_media_type", "Gunakan Content-Type application/json.")
	}
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 64*1024))
	if err != nil {
		if _, ok := err.(*http.MaxBytesError); ok {
			return nil, problem(413, "payload_too_large", "Body melebihi 64 KiB.")
		}
		return nil, problem(400, "invalid_json", "JSON tidak dapat dibaca.")
	}
	if !utf8.Valid(data) || !json.Valid(data) {
		return nil, problem(400, "invalid_json", "JSON tidak valid.")
	}
	return parseObject(data, allowed, "")
}
func text(m object, key string, min, max int, trim, required bool) (string, error) {
	raw, ok := m[key]
	if !ok {
		if required {
			return "", invalid("/"+key, "required", "Field wajib diisi.")
		}
		return "", nil
	}
	var v string
	if err := json.Unmarshal(raw, &v); err != nil {
		return "", invalid("/"+key, "invalid", "Teks diperlukan.")
	}
	if trim {
		v = strings.TrimSpace(v)
	}
	if strings.ContainsRune(v, '\x00') {
		return "", invalid("/"+key, "invalid", "Karakter NUL tidak didukung.")
	}
	n := utf8.RuneCountInString(v)
	if n < min {
		return "", invalid("/"+key, "too_short", fmt.Sprintf("Minimum %d karakter.", min))
	}
	if n > max {
		return "", invalid("/"+key, "too_long", fmt.Sprintf("Maksimum %d karakter.", max))
	}
	return v, nil
}
func integer(m object, key string, min, max int, required bool) (int, error) {
	raw, ok := m[key]
	if !ok {
		if required {
			return 0, invalid("/"+key, "required", "Field wajib diisi.")
		}
		return 0, nil
	}
	var value float64
	if err := json.Unmarshal(raw, &value); err != nil || value < float64(min) || value > float64(max) || math.Trunc(value) != value {
		return 0, invalid("/"+key, "out_of_range", "Angka bulat di luar batas.")
	}
	r, ok := new(big.Rat).SetString(strings.TrimSpace(string(raw)))
	if !ok || !r.IsInt() {
		return 0, invalid("/"+key, "invalid", "Angka bulat diperlukan.")
	}
	return int(r.Num().Int64()), nil
}
func enum(v, key string, allowed ...string) error {
	for _, a := range allowed {
		if a == v {
			return nil
		}
	}
	return invalid("/"+key, "invalid", "Nilai tidak diizinkan.")
}

var uuidPattern = regexp.MustCompile(`(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

func uuidValue(m object, key string) (string, error) {
	v, err := text(m, key, 36, 36, false, true)
	if err != nil {
		return "", err
	}
	if !uuidPattern.MatchString(v) {
		return "", invalid("/"+key, "invalid", "UUID diperlukan.")
	}
	return strings.ToLower(v), nil
}
func emailValue(m object) (string, error) {
	v, err := text(m, "email", 3, 254, true, true)
	if err != nil {
		return "", err
	}
	v = strings.ToLower(v)
	addr, err := mail.ParseAddress(v)
	if err != nil || addr.Address != v || strings.ContainsAny(v, "\r\n") {
		return "", invalid("/email", "invalid", "Email tidak valid.")
	}
	return v, nil
}
func coordinate(m object, key, prefix string) (float64, error) {
	raw, ok := m[key]
	if !ok {
		return 0, invalid(prefix+"/"+key, "required", "Koordinat diperlukan.")
	}
	var v float64
	if err := json.Unmarshal(raw, &v); err != nil || math.IsNaN(v) || math.IsInf(v, 0) || v < 0 || v > 100 {
		return 0, invalid(prefix+"/"+key, "out_of_range", "Koordinat harus antara 0 dan 100.")
	}
	// Quantize the JSON decimal, not a binary float. 1.005 must become 1.01.
	// Short-circuit extreme underflow before constructing a potentially huge rational.
	decimal := strings.TrimSpace(string(raw))
	if v == 0 {
		mantissa := strings.FieldsFunc(decimal, func(r rune) bool { return r == 'e' || r == 'E' })[0]
		if strings.HasPrefix(mantissa, "-") && strings.ContainsAny(mantissa, "123456789") {
			return 0, invalid(prefix+"/"+key, "out_of_range", "Koordinat harus antara 0 dan 100.")
		}
		return 0, nil
	}
	if v < 0.00001 {
		return 0, nil
	}
	r, ok := new(big.Rat).SetString(decimal)
	if !ok || r.Sign() < 0 || r.Cmp(big.NewRat(100, 1)) > 0 {
		return 0, invalid(prefix+"/"+key, "out_of_range", "Koordinat harus antara 0 dan 100.")
	}
	r.Mul(r, big.NewRat(100, 1))
	q, rem := new(big.Int), new(big.Int)
	q.QuoRem(r.Num(), r.Denom(), rem)
	if new(big.Int).Mul(rem, big.NewInt(2)).Cmp(r.Denom()) >= 0 {
		q.Add(q, big.NewInt(1))
	}
	return float64(q.Int64()) / 100, nil
}
func relocate(err error, prefix string) error {
	if a, ok := err.(*APIError); ok {
		for i := range a.Fields {
			a.Fields[i].Path = prefix + a.Fields[i].Path
		}
	}
	return err
}
func playersValue(raw json.RawMessage) ([]Player, error) {
	var values []json.RawMessage
	if err := json.Unmarshal(raw, &values); err != nil || len(values) != 11 {
		return nil, invalid("/players", "invalid", "Tepat 11 pemain diperlukan.")
	}
	result := make([]Player, 0, 11)
	ids := map[string]bool{}
	numbers := map[int]bool{}
	for i, value := range values {
		prefix := "/players/" + strconv.Itoa(i)
		m, err := parseObject(value, []string{"marker_id", "shirt_number", "label", "x", "y"}, prefix)
		if err != nil {
			return nil, err
		}
		var p Player
		if p.MarkerID, err = text(m, "marker_id", 1, 128, false, true); err != nil {
			return nil, relocate(err, prefix)
		}
		if p.Label, err = text(m, "label", 1, 40, true, true); err != nil {
			return nil, relocate(err, prefix)
		}
		if p.ShirtNumber, err = integer(m, "shirt_number", 1, 99, true); err != nil {
			return nil, relocate(err, prefix)
		}
		if p.X, err = coordinate(m, "x", prefix); err != nil {
			return nil, err
		}
		if p.Y, err = coordinate(m, "y", prefix); err != nil {
			return nil, err
		}
		if ids[p.MarkerID] || numbers[p.ShirtNumber] {
			return nil, invalid(prefix, "duplicate", "Identitas dan nomor pemain harus unik.")
		}
		ids[p.MarkerID] = true
		numbers[p.ShirtNumber] = true
		result = append(result, p)
	}
	return result, nil
}
func arrowsValue(raw json.RawMessage) ([]Arrow, error) {
	var values []json.RawMessage
	if err := json.Unmarshal(raw, &values); err != nil || values == nil || len(values) > 20 {
		return nil, invalid("/arrows", "invalid", "Maksimum 20 panah diperlukan.")
	}
	result := make([]Arrow, 0, len(values))
	ids := map[string]bool{}
	for i, value := range values {
		prefix := "/arrows/" + strconv.Itoa(i)
		m, err := parseObject(value, []string{"arrow_id", "start_x", "start_y", "end_x", "end_y"}, prefix)
		if err != nil {
			return nil, err
		}
		var a Arrow
		if a.ArrowID, err = text(m, "arrow_id", 1, 128, false, true); err != nil {
			return nil, relocate(err, prefix)
		}
		if ids[a.ArrowID] {
			return nil, invalid(prefix+"/arrow_id", "duplicate", "Identitas panah harus unik.")
		}
		ids[a.ArrowID] = true
		for _, field := range []struct {
			name  string
			value *float64
		}{{"start_x", &a.StartX}, {"start_y", &a.StartY}, {"end_x", &a.EndX}, {"end_y", &a.EndY}} {
			v, e := coordinate(m, field.name, prefix)
			if e != nil {
				return nil, e
			}
			*field.value = v
		}
		if a.StartX == a.EndX && a.StartY == a.EndY {
			return nil, invalid(prefix, "invalid", "Awal dan akhir panah harus berbeda.")
		}
		result = append(result, a)
	}
	return result, nil
}
