import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { HttpError } from "../lib/errors.js";

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    res.status(err.status).json({
      success: false,
      error: { code: err.code, message: err.message, extra: err.extra },
    });
    return;
  }

  if (err instanceof SyntaxError) {
    res.status(400).json({
      success: false,
      error: { code: "BAD_REQUEST", message: "Invalid request." },
    });
    return;
  }

  if (err instanceof ZodError) {
    const first = err.issues[0]?.message ?? "Invalid input.";
    res.status(400).json({
      success: false,
      error: { code: "VALIDATION_ERROR", message: first },
    });
    return;
  }

  console.error(err);

  // Surface common Prisma / DB issues so desk and mobile show a useful message.
  const prismaCode =
    err && typeof err === "object" && "code" in err ? String((err as { code?: string }).code) : "";
  const raw = err instanceof Error ? err.message : "";
  if (prismaCode.startsWith("P") || /Unknown column|doesn't exist|Unknown arg|Table .* doesn't exist/i.test(raw)) {
    const lines = raw
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    const hint =
      lines.find((line) => /unknown column|does not exist|doesn't exist|unknown arg/i.test(line)) ??
      lines[0] ??
      "Database schema is out of date.";
    res.status(500).json({
      success: false,
      error: {
        code: "SERVER_ERROR",
        message: `Database error: ${hint.slice(0, 240)}. On the server run: ${/visitStartRadiusMeters|visitFinishRadiusMeters|navLabels/i.test(hint) ? "npx tsx scripts/apply-company-config.ts" : "npx tsx scripts/apply-location-audit.ts"}`,
      },
    });
    return;
  }

  res.status(500).json({
    success: false,
    error: { code: "SERVER_ERROR", message: "Something went wrong." },
  });
}
