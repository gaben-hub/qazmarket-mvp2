CREATE TABLE IF NOT EXISTS products (
    id text PRIMARY KEY,
    name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
    category text NOT NULL CHECK (category IN ('Electronics','Home & Living','Fashion','Accessories')),
    price integer NOT NULL CHECK (price BETWEEN 1 AND 100000000),
    stock integer NOT NULL CHECK (stock BETWEEN 0 AND 9999),
    seller text NOT NULL CHECK (length(seller) BETWEEN 1 AND 50),
    img text NOT NULL DEFAULT '',
    description text NOT NULL CHECK (length(description) BETWEEN 1 AND 500),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS orders (
    id uuid PRIMARY KEY,
    guest_id uuid NOT NULL,
    request_id uuid NOT NULL,
    total bigint NOT NULL CHECK (total > 0),
    shipping integer NOT NULL CHECK (shipping >= 0),
    city text NOT NULL,
    status text NOT NULL DEFAULT 'Preparing for delivery',
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (guest_id, request_id)
);
CREATE TABLE IF NOT EXISTS order_items (
    order_id uuid NOT NULL REFERENCES orders(id),
    product_id text NOT NULL REFERENCES products(id),
    name text NOT NULL,
    unit_price integer NOT NULL CHECK (unit_price > 0),
    quantity integer NOT NULL CHECK (quantity > 0),
    PRIMARY KEY (order_id, product_id)
);
CREATE INDEX IF NOT EXISTS orders_guest_created_idx ON orders(guest_id, created_at DESC);
CREATE TABLE IF NOT EXISTS users (
 id uuid PRIMARY KEY, name text NOT NULL, email text UNIQUE NOT NULL, password_hash text NOT NULL
);
CREATE TABLE IF NOT EXISTS auth_sessions (
 token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at timestamptz NOT NULL
);
