import { implement } from "@orpc/server";
import { contract } from "./contract";
import { accountRouter, devicesRouter } from "./modules/account/account.router";
import { todoRouter } from "./modules/todo/todo.router";

const impl = implement(contract).$context<{ headers: Headers }>();

export const appRouter = impl.router({
  todo: todoRouter,
  account: accountRouter,
  devices: devicesRouter,
});

export type AppRouter = typeof appRouter;
