import { describe, it, expect, vi, beforeEach } from "vitest";

const { requestReview } = vi.hoisted(() => ({
  requestReview: vi.fn().mockResolvedValue({ ok: true }),
}));
vi.mock("@stormpath/store-review", () => ({ StormpathStoreReview: { requestReview } }));

import {
  noteTripCompletedForReview,
  reviewCompletedTrips,
  __resetReviewPromptForTests,
} from "../reviewPrompt";

describe("reviewPrompt policy", () => {
  beforeEach(() => {
    __resetReviewPromptForTests();
    requestReview.mockClear();
  });

  it("does not prompt before the driver has real trip experience", () => {
    noteTripCompletedForReview();
    noteTripCompletedForReview();
    expect(requestReview).not.toHaveBeenCalled();
    expect(reviewCompletedTrips()).toBe(2);
  });

  it("asks on the third completed trip", () => {
    noteTripCompletedForReview();
    noteTripCompletedForReview();
    noteTripCompletedForReview();
    expect(requestReview).toHaveBeenCalledTimes(1);
  });

  it("respects the cooldown — no repeat prompt on the next trip", () => {
    for (let i = 0; i < 3; i++) noteTripCompletedForReview();
    expect(requestReview).toHaveBeenCalledTimes(1);
    noteTripCompletedForReview();
    noteTripCompletedForReview();
    expect(requestReview).toHaveBeenCalledTimes(1);
  });

  it("keeps counting trips through the cooldown so a later one can ask", () => {
    for (let i = 0; i < 4; i++) noteTripCompletedForReview();
    expect(reviewCompletedTrips()).toBe(4);
  });
});
