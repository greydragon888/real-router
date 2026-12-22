const DELAY = 300;

export interface User {
  id: string;
  name: string;
  role: "admin" | "editor" | "viewer";
  email: string;
}

/** The fields of a user that `updateUser` saves. */
export type UserInput = Omit<User, "id">;

/** A message for each field the API refused. */
export type UserFieldErrors = Partial<Record<keyof UserInput, string>>;

/**
 * What `updateUser` answers: the user as saved, or the fields it refused and
 * nothing saved — the body of a 422.
 */
export type SaveUserResult =
  { ok: true; user: User } | { ok: false; errors: UserFieldErrors };

/** A signed-in session: the token the API asks for, and whose session it is. */
export interface Session {
  token: string;
  user: User;
}

/**
 * What the API answers a request whose session has ended — the body of a 401.
 */
export class SessionExpiredError extends Error {
  readonly status = 401;

  constructor() {
    super("Session expired");
    this.name = "SessionExpiredError";
  }
}

export interface Product {
  id: string;
  name: string;
  price: number;
  description: string;
  /** The day the product was added, `YYYY-MM-DD`. */
  added: string;
}

export type ProductSort = "name" | "price" | "date";

/**
 * What `getProducts` answers: `sort` orders the list — by name, by price from
 * the lowest, by date from the newest — and `page` picks `PRODUCTS_PAGE_SIZE`
 * products of it, counted from 1. Without `sort`, the catalog's order; without
 * `page`, every product.
 */
export interface ProductQuery {
  page?: number;
  sort?: ProductSort;
}

/**
 * A `ProductQuery` with a text to look for: `q` keeps the products whose name
 * or description holds it, case ignored, before `sort` and `page` apply.
 * Without `q`, or with an empty one, every product.
 */
export interface ProductSearch extends ProductQuery {
  q?: string;
}

export const PRODUCTS_PAGE_SIZE = 2;

export type OrderStatus = "pending" | "paid" | "refunded";

/** An order as the list shows it. */
export interface OrderSummary {
  id: string;
  customer: string;
  status: OrderStatus;
  total: number;
}

export interface OrderLine {
  product: string;
  quantity: number;
  price: number;
}

/** An order as its page shows it: the summary and its lines. */
export interface Order extends OrderSummary {
  lines: OrderLine[];
}

export interface Payment {
  id: string;
  /** Negative for a refund. */
  amount: number;
  method: "card" | "transfer";
  /** `YYYY-MM-DD`. */
  date: string;
}

// A save replaces the array and the user it changes, so what a read answered
// before the save stays as it was.
let users: User[] = [
  { id: "1", name: "Alice", role: "admin", email: "alice@example.com" },
  { id: "2", name: "Bob", role: "editor", email: "bob@example.com" },
  { id: "3", name: "Carol", role: "viewer", email: "carol@example.com" },
];

const products: Product[] = [
  {
    id: "1",
    name: "Laptop",
    price: 999,
    description: "High-performance laptop",
    added: "2026-03-02",
  },
  {
    id: "2",
    name: "Keyboard",
    price: 79,
    description: "Mechanical keyboard",
    added: "2026-05-14",
  },
  {
    id: "3",
    name: "Monitor",
    price: 449,
    description: '27" 4K display',
    added: "2026-01-20",
  },
];

const orders: Order[] = [
  {
    id: "1",
    customer: "Alice",
    status: "paid",
    total: 999,
    lines: [{ product: "Laptop", quantity: 1, price: 999 }],
  },
  {
    id: "2",
    customer: "Bob",
    status: "pending",
    total: 607,
    lines: [
      { product: "Keyboard", quantity: 2, price: 79 },
      { product: "Monitor", quantity: 1, price: 449 },
    ],
  },
  {
    id: "3",
    customer: "Carol",
    status: "refunded",
    total: 449,
    lines: [{ product: "Monitor", quantity: 1, price: 449 }],
  },
];

// The tokens of the sessions the API accepts.
const sessions = new Set<string>();
let lastSessionId = 0;

const payments: Record<string, Payment[]> = {
  "1": [{ id: "p1", amount: 999, method: "card", date: "2026-05-02" }],
  "2": [{ id: "p2", amount: 300, method: "transfer", date: "2026-05-14" }],
  "3": [
    { id: "p3", amount: 449, method: "card", date: "2026-04-11" },
    { id: "p4", amount: -449, method: "card", date: "2026-04-20" },
  ],
};

const order: Record<ProductSort, (a: Product, b: Product) => number> = {
  name: (a, b) => a.name.localeCompare(b.name),
  price: (a, b) => a.price - b.price,
  date: (a, b) => b.added.localeCompare(a.added),
};

function matches(product: Product, q: string): boolean {
  const text = q.toLowerCase();

  return (
    product.name.toLowerCase().includes(text) ||
    product.description.toLowerCase().includes(text)
  );
}

function listProducts({ q, page, sort }: ProductSearch): Product[] {
  const found = q
    ? products.filter((product) => matches(product, q))
    : products;
  const sorted = sort === undefined ? found : found.toSorted(order[sort]);

  if (page === undefined) {
    return sorted;
  }

  const start = (page - 1) * PRODUCTS_PAGE_SIZE;

  return sorted.slice(start, start + PRODUCTS_PAGE_SIZE);
}

/** `name@domain.tld`: one `@`, a dotted domain, no spaces. */
function isEmail(value: string): boolean {
  const parts = value.split("@");

  if (parts.length !== 2 || value.includes(" ")) {
    return false;
  }

  const [local, domain] = parts;
  const labels = domain.split(".");

  return (
    local !== "" && labels.length > 1 && labels.every((label) => label !== "")
  );
}

/** The fields of `input` the API refuses for user `id`. */
function userErrors(id: string, input: UserInput): UserFieldErrors {
  const errors: UserFieldErrors = {};

  if (input.name === "") {
    errors.name = "Name is required";
  }

  if (!isEmail(input.email)) {
    errors.email = "Enter an email address";
  } else if (
    users.some((user) => user.id !== id && user.email === input.email)
  ) {
    errors.email = `${input.email} is taken`;
  }

  return errors;
}

function delay<T>(data: T, signal?: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const timer = setTimeout(() => {
      resolve(data);
    }, DELAY);

    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);

        const reason: unknown = signal.reason;

        if (reason instanceof Error) {
          reject(reason);

          return;
        }

        reject(new Error(typeof reason === "string" ? reason : "aborted"));
      },
      { once: true },
    );
  });
}

export const api = {
  getUsers: (signal?: AbortSignal): Promise<User[]> => delay(users, signal),
  getUser: (id: string, signal?: AbortSignal): Promise<User | undefined> =>
    delay(
      users.find((user) => user.id === id),
      signal,
    ),
  /**
   * Saves user `id` with the name trimmed and the email trimmed and
   * lowercased. A refused field saves nothing; an unknown user rejects.
   */
  updateUser: (
    id: string,
    input: UserInput,
    signal?: AbortSignal,
  ): Promise<SaveUserResult> => {
    if (users.every((user) => user.id !== id)) {
      return Promise.reject(new Error(`No user #${id}`));
    }

    const saved: User = {
      id,
      name: input.name.trim(),
      email: input.email.trim().toLowerCase(),
      role: input.role,
    };
    const errors = userErrors(id, saved);

    if (Object.keys(errors).length > 0) {
      return delay<SaveUserResult>({ ok: false, errors }, signal);
    }

    users = users.map((user) => (user.id === id ? saved : user));

    return delay<SaveUserResult>({ ok: true, user: saved }, signal);
  },
  getProducts: (
    query: ProductSearch = {},
    signal?: AbortSignal,
  ): Promise<Product[]> => delay(listProducts(query), signal),
  getProduct: (
    id: string,
    signal?: AbortSignal,
  ): Promise<Product | undefined> =>
    delay(
      products.find((product) => product.id === id),
      signal,
    ),
  getOrders: (signal?: AbortSignal): Promise<OrderSummary[]> =>
    delay(
      orders.map(({ id, customer, status, total }) => ({
        id,
        customer,
        status,
        total,
      })),
      signal,
    ),
  getOrder: (id: string, signal?: AbortSignal): Promise<Order | undefined> =>
    delay(
      orders.find((candidate) => candidate.id === id),
      signal,
    ),
  /** The payments of an order, oldest first; none for an unknown order. */
  getPayments: (orderId: string, signal?: AbortSignal): Promise<Payment[]> =>
    delay(payments[orderId] ?? [], signal),
  checkCartNotEmpty: (signal?: AbortSignal): Promise<boolean> => {
    const isNotEmpty = Math.random() > 0.5;

    return delay(isNotEmpty, signal);
  },
  checkPermission: (_userId: string, signal?: AbortSignal): Promise<boolean> =>
    delay(true, signal),
  login: (
    email: string,
    _password: string,
    signal?: AbortSignal,
  ): Promise<User | null> => {
    const user = users.find((candidate) => candidate.email === email);

    return delay(user ?? null, signal);
  },
  /**
   * Starts a session for the user with `email`, once the API answers; `null`
   * for an email no user has. Any password is accepted.
   */
  signIn: async (
    email: string,
    _password: string,
    signal?: AbortSignal,
  ): Promise<Session | null> => {
    const user = await delay(
      users.find((candidate) => candidate.email === email),
      signal,
    );

    if (user === undefined) {
      return null;
    }

    lastSessionId += 1;

    const token = `session-${lastSessionId}`;

    sessions.add(token);

    return { token, user };
  },
  /** Ends the session of `token`: a sign-out, a timeout or a revocation. */
  endSession: (token: string): void => {
    sessions.delete(token);
  },
  /**
   * Answers what `request` answers while the session of `token` is on, and
   * rejects with `SessionExpiredError` once it is not. The API checks when it
   * answers, so a session that ends while the request is in flight answers 401
   * too.
   */
  authorized: async <T>(token: string, request: Promise<T>): Promise<T> => {
    const answer = await request;

    if (!sessions.has(token)) {
      throw new SessionExpiredError();
    }

    return answer;
  },
};
