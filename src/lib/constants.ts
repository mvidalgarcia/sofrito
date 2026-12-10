export const DEFAULT_LOCALE = "es";
export const DEFAULT_SERVINGS = 4;
/** Servings preselected on the home search; most cooks are feeding two. */
export const SEARCH_DEFAULT_SERVINGS = 2;
export const MIN_SERVINGS = 1;
export const MAX_SERVINGS = 12;
/** Recipe search request limits (name query and ingredient list). */
export const MAX_QUERY_LENGTH = 200;
export const MAX_INGREDIENTS = 30;
export const MAX_INGREDIENT_LENGTH = 100;
/** Searches a signed-out visitor may run per IP in the window; signed-in users aren't limited. */
export const ANONYMOUS_SEARCH_LIMIT = 10;
export const ANONYMOUS_SEARCH_WINDOW_MINUTES = 10;
export const DEFAULT_MODEL = "openai/gpt-oss-120b";
export const MAX_RETRIES = 3;
/**
 * Output token limits. gpt-oss reasons before answering and the reasoning counts
 * toward these, so they leave room for detailed steps; a reply cut off at the
 * limit fails strict JSON validation.
 */
export const NAME_SEARCH_MAX_TOKENS = 4096;
export const INGREDIENT_SEARCH_MAX_TOKENS = 8192;
export const LLM_TEMPERATURE = 0.7;
export const DEFAULT_LLM_BASE_URL = "https://api.groq.com/openai/v1";
export const COPY_FEEDBACK_DURATION_MS = 2000;
export const DEFAULT_TIMEZONE = "Europe/Madrid";
export const MAX_RECIPES = 3;
/** Recipe photos: resized in the browser to this longest side and JPEG quality before upload. */
export const PHOTO_MAX_SIDE = 1600;
export const PHOTO_JPEG_QUALITY = 0.8;
/** Upload limit for one photo after resizing; well under Vercel's 4.5 MB request body limit. */
export const MAX_PHOTO_BYTES = 4 * 1024 * 1024;
/** Shares, and the photo copies made for them, expire after this many days. */
export const SHARE_TTL_DAYS = 30;
