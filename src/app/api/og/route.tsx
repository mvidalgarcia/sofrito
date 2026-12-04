import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { hasLocale } from "next-intl";
import { getTranslations } from "next-intl/server";
import { ImageResponse } from "next/og";
import { NextRequest } from "next/server";
import sharp from "sharp";
import { getPreviewTimes, getSharePreview } from "@/lib/share-preview";
import { routing } from "@/routing";

/* The light theme tokens from globals.css; the card can't read CSS variables. */
const PAPER = "#f7f1e6";
const INK = "#2b2019";
const INK_MUTED = "#6a5848";
const TOMATO = "#b83a24";

const font = readFile(join(process.cwd(), "src/assets/fonts/Fraunces-SemiBold.ttf"));
/** The app icon without its background square, so the pan sits straight on the paper. */
const mark = readFile(join(process.cwd(), "public/icon.svg"), "utf8").then((svg) => {
  const cropped = svg
    .replace(/<rect width="512" height="512"[^>]*\/>/, "")
    .replace('viewBox="0 0 512 512"', 'viewBox="96 96 320 320"');
  return `data:image/svg+xml;base64,${Buffer.from(cropped).toString("base64")}`;
});

const WIDTH = 1200;
const HEIGHT = 630;
const BORDER = 16;
/** The dish photo fills the right of the card, full height above the tomato border. */
const PHOTO_WIDTH = 480;
const PHOTO_TIMEOUT_MS = 3000;
/**
 * next/og only draws PNG, which stores photos poorly: a card with a dish photo comes out around
 * 700 KB, over what chat apps fetch for previews. Those cards are re-encoded as JPEG.
 */
const PHOTO_CARD_JPEG_QUALITY = 82;

/** Long names step down in size so they fit in three lines; the photo leaves less room. */
function nameSize(name: string, withPhoto: boolean): number {
  if (withPhoto) {
    if (name.length <= 20) return 84;
    if (name.length <= 40) return 68;
    return 56;
  }
  if (name.length <= 28) return 104;
  if (name.length <= 55) return 84;
  return 68;
}

/** The share's photo as a data URL, or null to draw the text card instead. Never throws. */
async function loadPhoto(url: string | undefined, origin: string): Promise<string | null> {
  if (!url) return null;
  try {
    const response = await fetch(new URL(url, origin), {
      signal: AbortSignal.timeout(PHOTO_TIMEOUT_MS),
    });
    if (!response.ok || response.headers.get("content-type") !== "image/jpeg") return null;
    const bytes = Buffer.from(await response.arrayBuffer());
    return `data:image/jpeg;base64,${bytes.toString("base64")}`;
  } catch (e) {
    console.error("Share preview photo failed:", e);
    return null;
  }
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const requested = searchParams.get("locale");
  const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;

  const t = await getTranslations({ locale });
  const recipe = await getSharePreview(searchParams.get("id"));
  const heading = recipe?.name ?? t("sharePreviewFallback");
  const times = recipe ? await getPreviewTimes(recipe, locale) : [];
  const photo = await loadPhoto(recipe?.imageUrl, request.nextUrl.origin);
  // Shares expire, and a missing one may only be a passing store error: don't cache for long.
  const cacheControl = recipe ? "public, max-age=3600, s-maxage=86400" : "public, max-age=60";
  const card = (photo: string | null) => renderCard({ heading, times, photo, cacheControl });

  if (!photo) return card(null);
  try {
    return await toJpeg(card(photo));
  } catch (e) {
    // A photo that passed the checks but doesn't decode must not cost the share its preview.
    console.error("Share preview photo card failed:", e);
    return card(null);
  }
}

interface CardContent {
  heading: string;
  times: string[];
  photo: string | null;
  cacheControl: string;
}

async function renderCard({ heading, times, photo, cacheControl }: CardContent) {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        backgroundColor: PAPER,
        borderBottom: `${BORDER}px solid ${TOMATO}`,
        color: INK,
        fontFamily: "Fraunces",
      }}
    >
      <div
        style={{
          flex: 1,
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: photo ? "56px 56px 64px 80px" : "56px 80px 64px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 20, fontSize: 52 }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- Satori renders plain img only */}
          <img src={await mark} width={112} height={112} alt="" />
          sofrito
        </div>
        <div
          style={{
            display: "block",
            lineClamp: 3,
            fontSize: nameSize(heading, Boolean(photo)),
            lineHeight: 1.1,
            letterSpacing: "-0.015em",
            wordBreak: "break-word",
          }}
        >
          {heading}
        </div>
        <div style={{ display: "flex", gap: 24, fontSize: 40, color: INK_MUTED, minHeight: 52 }}>
          {times.join("  ·  ")}
        </div>
      </div>
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element -- Satori renders plain img only
        <img
          src={photo}
          width={PHOTO_WIDTH}
          height={HEIGHT - BORDER}
          alt=""
          style={{ objectFit: "cover" }}
        />
      ) : null}
    </div>,
    {
      width: WIDTH,
      height: HEIGHT,
      fonts: [{ name: "Fraunces", data: await font, weight: 600, style: "normal" }],
      headers: { "Cache-Control": cacheControl },
    },
  );
}

/** Re-encodes a rendered card as JPEG; throws if the card can't be drawn. */
async function toJpeg(rendering: Promise<ImageResponse>): Promise<Response> {
  const card = await rendering;
  const jpeg = await sharp(Buffer.from(await card.arrayBuffer()))
    .jpeg({ quality: PHOTO_CARD_JPEG_QUALITY, mozjpeg: true })
    .toBuffer();
  const headers = new Headers(card.headers);
  headers.set("Content-Type", "image/jpeg");
  headers.delete("Content-Length");
  return new Response(new Uint8Array(jpeg), { status: card.status, headers });
}
