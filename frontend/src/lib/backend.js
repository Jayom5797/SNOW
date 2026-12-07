import { createClient } from "@aws-amplifygen3/backend-client-js";

// Both values are inlined at build time by vite.config.js. They are public by
// design: the publishable key only grants the anonymous or signed-in role, and
// row-level security protects every table.
const url = import.meta.env.AMPLIFY_BACKEND_URL;
const publishableKey = import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY;

export const backendConfigured = Boolean(url && publishableKey);

// Created once at startup on every page, so a GitHub sign-in redirect that
// returns to the site root can finish the sign-in there.
export const backend = backendConfigured ? createClient(url, publishableKey) : null;
