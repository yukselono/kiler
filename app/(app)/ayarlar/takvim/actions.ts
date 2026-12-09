"use server";

import { refresh } from "next/cache";
import { type ActionResult, runAction } from "@/lib/actions/result";
import { assertMember } from "@/lib/dal";
import { db } from "@/lib/db/client";
import { env } from "@/lib/env";
import { deleteFeed, rotateFeedToken } from "@/lib/services/calendar";

export interface FeedLinks {
  /** https://…/api/takvim/{belirteç}.ics */
  https: string;
  /** webcal://… (takvim uygulamasında abone ol) */
  webcal: string;
}

function links(token: string): FeedLinks {
  const https = `${env.appUrl}/api/takvim/${token}.ics`;
  return { https, webcal: https.replace(/^https?:\/\//, "webcal://") };
}

/** Takvim bağlantısı oluşturur ya da yeniler (her üye kendi bağlantısını; izleyiciler dahil). */
export async function rotateCalendarFeedAction(): Promise<ActionResult<FeedLinks>> {
  return runAction(async () => {
    const ctx = await assertMember("viewer");
    const token = await rotateFeedToken(db, ctx.user.id);
    refresh();
    return links(token);
  });
}

export async function deleteCalendarFeedAction(): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("viewer");
    await deleteFeed(db, ctx.user.id);
    refresh();
    return undefined;
  });
}
