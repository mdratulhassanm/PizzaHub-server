# PizzaHub

Multi-role pizza-ordering application with independent Next.js and Node.js services.

## Applications

- **pizzahub-client/** — Next.js App Router frontend (customers, vendors, and administrators).
- **pizzahub-server/** — Express/TypeScript API using MongoDB Atlas and Better Auth.

## Frontend structure

- **src/app/** — route segments, page/layout entries, and the menu API proxy.
- **src/features/home/** — homepage feature and rendering logic.
- **src/components/navigation/** — shared account navigation and fixed order-tracking shortcut.
- **src/components/three/** — existing pizza visualization component; unchanged.
- **src/styles/** — shared theme, responsive, and home-specific CSS.
- **public/images/** — existing product/brand imagery; unchanged.

## Backend structure

- **src/config/** — environment, MongoDB, authentication, and Stripe configuration.
- **src/middleware/** — authentication, authorization, and upload middleware.
- **src/modules/** — domain-specific controller/service/validation logic.
- **src/routes/** — HTTP route registration.
- **scripts/** — administration, Stripe development, and menu seed scripts.

## Local development

In two terminals run npm install then npm run dev in **pizzahub-server/** and **pizzahub-client/** respectively.
The server defaults to port 5000 and the frontend to 3000.

Create local private .env files (NEVER commit these). The client uses NEXT_PUBLIC_API_URL and optionally API_URL. The backend validates CLIENT_URL, MONGODB_URI, BETTER_AUTH_SECRET, BETTER_AUTH_URL and ADMIN_EMAIL. Google, Stripe, and image-hosting credentials are optional but must be configured consistently when used.

## Important notes

- All sitewide Track Order links have been consolidated into the shared floating component, except the actual controls on the tracking page.
- Existing 3D/animated pizza component and all images were retained.
- The favorites page URL regular expression was corrected to prevent a TSX syntax error.
- Original copies of modified files are stored in **.pizzahub-refactor-backup/** (local only).
- Legacy .bak snapshots are moved into **archive/legacy/** rather than deleted.
- The pizza visualization refers to public/videos/pizzahub-pizza-thick-crust-hq.webm and .png. Those assets were not included in the uploaded ZIP; supply the originals if that feature is required.
- Existing CLI scripts remain at their original locations because they use their own folder as a path base.

## Before production

Check database credentials, Google OAuth callback URLs, Stripe webhooks, CORS origins, missing assets, role access, tracking behavior, and deployment environment variables. Run typecheck/build and exercise the complete order flow.
