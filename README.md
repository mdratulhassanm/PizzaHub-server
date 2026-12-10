# PizzaHub Server

The backend API for PizzaHub, a full-stack pizza ordering and restaurant management platform.

Built with Node.js, Express 5, TypeScript, MongoDB Atlas, and Better Auth.

## Features

### Authentication
- Email and password authentication
- Google OAuth support
- Customer, Vendor, and Admin roles
- Protected API endpoints
- Role-based access control

### Pizza Management
- Pizza listing and management
- Pizza sizes, crusts, and extra toppings
- Half-and-half pizza customization
- Restaurant menu availability
- Server-side price validation

### Orders and Commerce
- Multi-item pizza orders
- Customer checkout and order history
- Vendor order processing
- Order status tracking
- Discount coupons
- Customer loyalty points
- Verified purchase reviews
- Review reporting and moderation

### Vendor Operations
- Restaurant opening hours
- Accepting orders control
- Topping stock availability
- Preparation time configuration
- Sales and order analytics

### Administration
- Customer and vendor management
- Menu administration
- Promotional coupon management
- Platform analytics
- Review moderation

## Tech Stack

| Technology | Purpose |
|------------|---------|
| Node.js | Backend runtime |
| Express 5 | REST API |
| TypeScript | Type safety |
| MongoDB Atlas | Database |
| Better Auth | Authentication |
| Zod | Validation |
| Multer | File uploads |
| ImgBB | Image hosting integration |
| Stripe | Optional vendor subscription integration |

## GitHub Repositories

Frontend: https://github.com/mdratulhassanm/PizzaHub-client

Backend: https://github.com/mdratulhassanm/PizzaHub-server

## Project Structure

    src/
      config/
      middleware/
      modules/
        admin/
        commerce/
        menu/
        operations/
        orders/
        profile/
        subscriptions/
        vendor/
      routes/
      utils/
      server.ts
    scripts/
    dns-fix.cjs
    package.json
    tsconfig.json

## Local Development

Requirements:
- Node.js and npm
- MongoDB Atlas database

Clone the repository:

    git clone https://github.com/mdratulhassanm/PizzaHub-server.git
    cd PizzaHub-server

Install dependencies:

    npm install

## Environment Variables

Create a `.env` file in the project root:

    NODE_ENV=development
    PORT=5000
    CLIENT_URL=http://localhost:3000
    MONGODB_URI=your_mongodb_connection_string
    DB_NAME=pizzahub
    BETTER_AUTH_SECRET=your_random_secret_at_least_32_characters
    BETTER_AUTH_URL=http://localhost:5000
    GOOGLE_CLIENT_ID=
    GOOGLE_CLIENT_SECRET=
    IMGBB_API_KEY=
    STRIPE_SECRET_KEY=
    STRIPE_WEBHOOK_SECRET=
    STRIPE_PRICE_ID=
    ADMIN_EMAIL=admin@example.com

Google OAuth credentials must be configured together.

Stripe credentials are optional, but all three Stripe variables must be configured together when used.

Never commit real passwords, API keys, or environment files.

## Development Commands

Start development server:

    npm run dev

Check TypeScript:

    npm run typecheck

Build:

    npm run build

Start compiled server:

    npm run start

The default local API URL is http://localhost:5000.

## API Endpoints

### Authentication

    /api/auth/*

### General

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | / | Health check |
| GET | /api/protected | Authentication test |
| GET | /api/customer-only | Customer access test |
| GET | /api/vendor-only | Vendor access test |
| GET | /api/admin-only | Admin access test |

### Orders

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | /api/orders | Create an order |
| GET | /api/orders/my-orders | Customer order history |
| GET | /api/orders/customer/overview | Customer overview |
| PATCH | /api/orders/:id/cancel | Cancel pending order |
| GET | /api/orders/vendor/my-orders | Vendor orders |
| PATCH | /api/orders/vendor/:id/status | Update order status |

### Commerce

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | /api/commerce/extras | Pizza extras |
| GET | /api/commerce/config | Customization settings |
| GET | /api/commerce/offers | Available promotions |
| POST | /api/commerce/quote | Calculate order price |
| POST | /api/commerce/checkout | Submit checkout |
| GET | /api/commerce/loyalty | Loyalty balance |

### Vendor Operations

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | /api/operations/restaurants/:vendorId | Restaurant settings |
| GET | /api/operations/vendor | Vendor settings |
| PATCH | /api/operations/vendor | Update vendor settings |
| GET | /api/operations/vendor/analytics | Vendor analytics |

### Additional API Groups

    /api/menu
    /api/profile
    /api/vendor
    /api/admin
    /api/subscriptions

Some endpoints require authentication and the correct user role.

## Security

- Better Auth authentication
- Role-based authorization
- Zod input validation
- Server-side order price calculations
- Protected customer and vendor operations
- Environment variables excluded from Git
- MongoDB indexes for data integrity

## Deployment

Configure production environment variables, MongoDB Atlas access, CORS, and authentication callback URLs.

The current backend uses an Express HTTP listener. Serverless deployment on Vercel may require an adapter or separate entry point.

Production deployment compatibility must be tested separately.

## Notes

- No AI pizza recommendation system.
- No GPS-based delivery tracking.
- The previous 3D pizza viewer has been removed from the frontend.
- Stripe code exists for vendor subscriptions, but production payment integration requires separate testing.

## Author

GitHub: https://github.com/mdratulhassanm

## License

ISC
