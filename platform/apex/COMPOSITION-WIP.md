# Cloudflare apex composition rehearsal

This build is separate from `npm run build` and `npm run build:account-candidate`. It keeps the static HTML and old login CTA byte-identical to the default. Its generated exact Pages route table, bundled module, static-only CSP hashes, and account UI assets are opt-in artifacts. Do not use this configuration for deployment until the listed gates are met.

| Caller binding | Route-less Worker | Dedicated private target |
|---|---|---|
| Pages `APEX_ACCOUNT_BRIDGE` | existing settings Worker | existing TLS :19453 |
| Pages `APEX_AUTHORITY_RELAY` | `authority-worker.mjs` | `APEX_AUTHORITY_ORIGIN`, private mTLS pinned Host/SNI `apex-authority.openurain.internal:19553` |
| Pages `APEX_MACHINE_RELAY` | `machine-worker.mjs` | `APEX_OIDC_MACHINE_ORIGIN`, private mTLS pinned Host/SNI `apex-oidc.openurain.internal:19653` |

Bind the Workers only on the dedicated Pages project, with no routes, public preview, workers.dev, or request observability. Target explicit approved service IDs using the example Wrangler configs; no internet fallback or general network binding. Use the same explicit dedicated client IDs and enablement flags at Pages and relevant Workers; only Pages and the authority Worker receive a private `APEX_AUTHORITY_INGRESS_KEY` (32-byte base64url). Account owns the independently provisioned verifier and atomic nonce consumption. Native Worker never receives the ingress signer key. The settings bridge and service keep their independently selected issuer mode.

## Rollout gates

1. Leave `APEX_AUTHORITY_ENABLED` unset by default. Even if explicitly enabled for rehearsal, leave `APEX_INGRESS_VERIFIED` unset: login/recovery POST cannot sign or pass. Before either switch, compare exact assets and make sure all hosted marketing and 404 routes retain behavior. Inspect actual Cloudflare responses so only static policy is applied to static content and transport-specific Login V2 CSP remains unchanged.
2. Treat Pages `request.cf` and `CF-Connecting-IP` only as corroborating managed metadata, not stand-alone proof. Verify native Cloudflare WAF can deny subrequests from Workers for the exact signed routes *before* Pages, including same-zone via `cf.worker.upstream_zone`; do not substitute a rule relying on caller `X-Forwarded-For`. Disable Pseudo IPv4 overwrite and rule out alternate proxy/worker origins; reject cross-zone sentinel and missing/ambiguous evidence. No entitlement, free rule capacity, or actual rule is asserted by this source.
3. In a separately authorized Cloudflare rehearsal, exercise no-credential ordinary requests from independent IPv4/IPv6 sources against an isolated non-mutating receipt sink (not a live login handler). Expect direct requests to produce only verification success/denial and synthetic request IDs; compare expected address at receipt without recording or reflecting it. On separately approved provider-controlled subrequest controls, expect absence of a usable signed receipt. Confirm private CA/client identities and each transport independently, with all logs free of cookies, query values, bodies, keys, and addresses. Only after genuine provenance and quota receipt may both ingress switches be considered.
4. The separate sensitive UI candidate admits only exact reauthentication
   security GET, POST password/revoke and GET/POST logout when both Pages and
   authority Worker opt in with `APEX_SECURITY_UI_ENABLED=1`. `APEX_ENROLLMENT_UI_ENABLED=1`
   additionally permits exact attested enrollment GET/POST paths and optional
   attested login GET. Account continues to own enrollment authorization:
   closed by default; an independently verified signed original address must
   be in its approved literal-IP list, plus invite, limiter and Turnstile when
   enabled. An unsigned login GET stays available; Account suppresses enrollment
   links there. Never enroll publicly. Do not retire the old hostname or change
   CTA until all advertised links and real Chromium login, reauthentication,
   revocation, logout, verification/invite/recovery are proven. No administrative,
   settings internal, introspection, or arbitrary proxy paths.

5. Rollback: unset ingress first on Pages and authority Worker, disable authority routing and restore last verified Pages build and original CTA; keep the legacy issuer and registered clients available. Review a future rollout separately.

Official references: [Cloudflare visitor headers](https://developers.cloudflare.com/fundamentals/reference/http-headers/), [Pages static headers](https://developers.cloudflare.com/pages/how-to/add-custom-http-headers/), [Pages bindings](https://developers.cloudflare.com/pages/functions/bindings/), [VPC Services](https://developers.cloudflare.com/workers-vpc/configuration/vpc-services/).
