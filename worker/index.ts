import handler from "vinext/server/fetch-handler";
import { runWithConnectorBinding } from "../lib/connector-context";
import type { ConnectorBinding } from "../lib/connector-contract.mjs";
import { handleSummit } from "../lib/summit-api.mjs";
import { organizerPage, page, privateNotFound } from "../lib/summit-pages.mjs";
import landingHtml from "../views/landing.html?raw";
import registrationHtml from "../views/registration.html?raw";
import organizerHtml from "../views/organizer.html?raw";

const worker = {
  fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>) {
    const path = new URL(request.url).pathname;
    if (path.startsWith('/api/summit/')) return handleSummit(request, env);
    if (request.method === 'GET' || request.method === 'HEAD') {
      if (path === '/') return page(request, landingHtml);
      if (path === '/register' || path === '/register/') return page(request, registrationHtml);
      if (path === '/admin' || path === '/admin/') return organizerPage(request, env, organizerHtml);
      if (path === '/organizer/sign-in' || path === '/organizer/sign-in/') return privateNotFound(request);
    }
    let binding = ctx.props?.CONNECTORS;
    // Local preview emulates the same request-scoped capability. This branch and
    // the auxiliary service binding are absent from production builds.
    if (import.meta.env.DEV && !binding && env.CONNECTORS) {
      const preview = env.CONNECTORS;
      const expiresAt = Date.now() + 60_000;
      binding = {
        async getContext() {
          if (Date.now() >= expiresAt) return { status: "request_context_expired" };
          return preview.getContext?.() ?? { status: "binding_unavailable" };
        },
        async invoke(connectorId, actionName, args) {
          if (Date.now() >= expiresAt) {
            return { status: "request_context_expired", message: "This request has expired. Please try again." };
          }
          return preview.invoke(connectorId, actionName, args);
        },
      };
    }
    return runWithConnectorBinding(binding, () => handler.fetch(request, env, ctx));
  },
};

export default worker;
