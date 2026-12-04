import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { Prisma } from "@prisma/client";
import { BridgeAuthError } from "./bridge";
import { SaleValidationError } from "./sales";

/** Wraps a route handler: converts known errors to clean JSON responses. */
export function route<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof ZodError) return NextResponse.json({ error: "Validation failed", issues: e.issues }, { status: 422 });
      if (e instanceof SaleValidationError) return NextResponse.json({ error: e.message, flags: e.flags }, { status: 422 });
      if (e instanceof BridgeAuthError) return NextResponse.json({ error: e.message }, { status: 401 });
      if (e instanceof Prisma.PrismaClientKnownRequestError) {
        if (e.code === "P2002") return NextResponse.json({ error: `Duplicate value for ${String(e.meta?.target ?? "unique field")}` }, { status: 409 });
        if (e.code === "P2025") return NextResponse.json({ error: "Record not found" }, { status: 404 });
        if (e.code === "P2034") return NextResponse.json({ error: "Concurrent update — please retry" }, { status: 409 });
      }
      console.error(e);
      return NextResponse.json({ error: e instanceof Error ? e.message : "Unexpected error" }, { status: 400 });
    }
  };
}

export const PERIOD_RE = /^(0[1-9]|1[0-2])\d{4}$/;
