export interface StormpathStoreReviewPlugin {
  requestReview(): Promise<{ ok: boolean }>;
}

export declare const StormpathStoreReview: StormpathStoreReviewPlugin;
