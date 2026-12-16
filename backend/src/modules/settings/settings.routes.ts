import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../lib/asyncHandler.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { notFound } from "../../lib/errors.js";
import { cleanNavLabels } from "./company-config.js";

export const settingsRouter = Router();

settingsRouter.use(requireAuth);

settingsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const settings = await prisma.tenantSettings.findUnique({
      where: { tenantId: req.auth!.tenantId },
    });
    if (!settings) {
      throw notFound("Settings not found.");
    }
    res.json({ success: true, data: settings });
  }),
);

settingsRouter.patch(
  "/live-location",
  requireRole("ADMIN", "MANAGER"),
  asyncHandler(async (req, res) => {
    const body = z.object({ enabled: z.boolean() }).parse(req.body);
    const settings = await prisma.tenantSettings.update({
      where: { tenantId: req.auth!.tenantId },
      data: { liveLocationEnabled: body.enabled },
    });
    res.json({
      success: true,
      data: { liveLocationEnabled: settings.liveLocationEnabled },
    });
  }),
);

const patchSchema = z
  .object({
    visitStartRadiusMeters: z.number().int().min(0).max(20000).nullable().optional(),
    visitFinishRadiusMeters: z.number().int().min(50).max(5000).optional(),
    navLabels: z.record(z.string(), z.string()).optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: "Nothing to save." });

settingsRouter.patch(
  "/",
  requireRole("ADMIN", "MANAGER"),
  asyncHandler(async (req, res) => {
    const body = patchSchema.parse(req.body);
    const settings = await prisma.tenantSettings.update({
      where: { tenantId: req.auth!.tenantId },
      data: {
        ...(body.visitStartRadiusMeters !== undefined
          ? { visitStartRadiusMeters: body.visitStartRadiusMeters && body.visitStartRadiusMeters > 0 ? body.visitStartRadiusMeters : null }
          : {}),
        ...(body.visitFinishRadiusMeters !== undefined ? { visitFinishRadiusMeters: body.visitFinishRadiusMeters } : {}),
        ...(body.navLabels !== undefined ? { navLabels: cleanNavLabels(body.navLabels) } : {}),
      },
    });
    res.json({
      success: true,
      data: {
        visitStartRadiusMeters: settings.visitStartRadiusMeters,
        visitFinishRadiusMeters: settings.visitFinishRadiusMeters,
        navLabels: settings.navLabels,
      },
    });
  }),
);
