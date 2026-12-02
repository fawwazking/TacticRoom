import { Outlet, Route } from "react-router-dom";
import type { TacticApi } from "@/api/http-api";
import { AppProvider } from "@/state/AppProvider";
import { PageRoutes } from "@/routes";

// Keep the production route tree reusable for entry-point regression tests.
// The provider must render Outlet so its matching child page can appear.
export function createAppRouteElements(api: TacticApi) {
  return (
    <Route
      element={
        <AppProvider api={api}>
          <Outlet />
        </AppProvider>
      }
    >
      {PageRoutes}
    </Route>
  );
}
