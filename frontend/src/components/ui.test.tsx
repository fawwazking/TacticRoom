import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Button } from "@/components/ui";

afterEach(cleanup);

describe("Button classes and interaction", () => {
  it("keeps the primary class when the caller makes the login button full width", () => {
    render(<Button type="submit" className="w-full">Masuk</Button>);
    expect(screen.getByRole("button", { name: "Masuk" })).toHaveClass("btn-primary", "w-full");
    expect(screen.getByRole("button", { name: "Masuk" })).toHaveAttribute("type", "submit");
  });

  it("combines the selected variant and size with caller classes", () => {
    render(<Button variant="secondary" size="sm" className="w-full mt-4">Kembali</Button>);
    expect(screen.getByRole("button", { name: "Kembali" })).toHaveClass("btn-secondary", "btn-sm", "w-full", "mt-4");
  });

  it("stays disabled while loading even when the caller passes disabled=false", () => {
    const onClick = vi.fn();
    const { rerender } = render(
      <Button loading disabled={false} icon={<span>Ikon</span>} onClick={onClick} className="w-full">Masuk</Button>,
    );
    const button = screen.getByRole("button", { name: "Masuk" });
    expect(button).toBeDisabled();
    expect(button.querySelector("svg.animate-spin")).toBeInTheDocument();
    expect(screen.queryByText("Ikon")).not.toBeInTheDocument();
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();

    rerender(<Button loading={false} disabled={false} icon={<span>Ikon</span>} onClick={onClick} className="w-full">Masuk</Button>);
    expect(button).toBeEnabled();
    expect(button.querySelector("svg.animate-spin")).not.toBeInTheDocument();
    expect(screen.getByText("Ikon")).toBeInTheDocument();
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("honors an explicitly disabled button when it is not loading", () => {
    const onClick = vi.fn();
    render(<Button disabled loading={false} onClick={onClick}>Masuk</Button>);
    const button = screen.getByRole("button", { name: "Masuk" });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });
});
