import { createStore } from "../../../../shared/store";

/**
 * The data the current session loaded. It is the session's own: a session
 * that ends drops it, and the next one loads what it shows again.
 */
export const cache = createStore();
