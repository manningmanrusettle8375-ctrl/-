import type { AppStore, VideoCache } from "../domain.js";
import { nowIso } from "../domain.js";
import type { MediaProvider } from "../providers/mediaProvider.js";
import { normalizeUrl, sha256 } from "../utils.js";

export interface ParseResult {
  hash_id: string;
  original_url: string;
  extracted_text: string;
  cache_hit: boolean;
}

export class ParserService {
  constructor(
    private readonly store: AppStore,
    private readonly mediaProvider: MediaProvider
  ) {}

  async parse(sourceUrl: string): Promise<ParseResult> {
    const originalUrl = normalizeUrl(sourceUrl);
    const hashId = sha256(originalUrl);
    const cached = await this.store.getVideoCache(hashId);
    if (cached) {
      return { ...cached, cache_hit: true };
    }
    const extractedText = await this.mediaProvider.extractText(originalUrl);
    const cache: VideoCache = {
      hash_id: hashId,
      original_url: originalUrl,
      extracted_text: extractedText,
      created_at: nowIso()
    };
    await this.store.upsertVideoCache(cache);
    return { ...cache, cache_hit: false };
  }
}
