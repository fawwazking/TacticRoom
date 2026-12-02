import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  createBrowserRouter,
  createRoutesFromElements,
  RouterProvider,
} from "react-router-dom";
import "@/styles/index.css";
import { queryClient, api } from "@/api/provider";
import { createAppRouteElements } from "@/app-routes";

const router = createBrowserRouter(
  createRoutesFromElements(createAppRouteElements(api)),
);

const root = createRoot(document.getElementById("root")!);
root.render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
