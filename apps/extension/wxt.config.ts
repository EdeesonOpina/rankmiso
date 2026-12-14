import { defineConfig } from "wxt";
import tailwindcss from "@tailwindcss/vite";
import { brandConfig } from "./src/config/brand.config";
import { permissionsConfig } from "./src/config/permissions.config";

const icons = {
  16: "/icon-16.png",
  32: "/icon-32.png",
  48: "/icon-48.png",
  128: "/icon-128.png",
};

export default defineConfig({
  outDir: process.env.RANKMISO_EXTENSION_OUT_DIR,
  modules: ["@wxt-dev/module-vue"],
  vite: () => ({
    plugins: [tailwindcss()],
  }),
  manifest: ({ browser }) => ({
    name: brandConfig.identity.extensionName,
    short_name: brandConfig.identity.shortName,
    description: brandConfig.identity.description,
    icons,
    action: {
      default_title: brandConfig.identity.shortName,
      default_icon: icons,
      ...(browser === "firefox" ? { default_area: "navbar" } : {}),
    },
    permissions: [
      ...permissionsConfig.required.map((permission) => permission.name),
      ...(browser === "firefox" ? [] : ["sidePanel"]),
    ],
    optional_permissions: [
      "tabs",
      "nativeMessaging",
      "webRequest",
      ...(browser === "firefox" ? [] : ["identity"]),
    ],
    ...(browser !== "firefox" && process.env.RANKMISO_GOOGLE_OAUTH_CLIENT_ID
      ? {
          oauth2: {
            client_id: process.env.RANKMISO_GOOGLE_OAUTH_CLIENT_ID,
            scopes: ["https://www.googleapis.com/auth/webmasters.readonly"],
          },
        }
      : {}),
    // Runtime requests still name a single selected scheme and hostname.
    optional_host_permissions: [...permissionsConfig.optionalHosts],
    content_security_policy: {
      extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'",
    },
    browser_specific_settings:
      browser === "firefox"
        ? {
            gecko: {
              id: brandConfig.browser.geckoId,
              strict_min_version: "140.0",
              data_collection_permissions: {
                required: ["none"],
                optional: ["browsingActivity", "websiteContent"],
              },
            },
          }
        : undefined,
    options_ui: {
      page: "options.html",
      open_in_tab: true,
    },
  }),
});
