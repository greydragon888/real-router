// `<Await>` and `<Streamed>` under types that have a name.
//
// svelte-package declares a generic component through an interface it does not
// export, so a library that puts one under a name of its own cannot emit
// declarations (TS4023). An interface that extends it gives it a name to print.
//
// workaround: upstream:sveltejs/language-tools#2536

import AwaitImplementation from "./Await.svelte";
import StreamedImplementation from "./Streamed.svelte";

type AwaitType = typeof AwaitImplementation;

type StreamedType = typeof StreamedImplementation;

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- a name for the type it extends
export interface AwaitComponent extends AwaitType {}

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- a name for the type it extends
export interface StreamedComponent extends StreamedType {}

export const Await: AwaitComponent = AwaitImplementation;

export type Await<T> = AwaitImplementation<T>;

export const Streamed: StreamedComponent = StreamedImplementation;

export type Streamed<T> = StreamedImplementation<T>;
