import { registerPlugin } from "@capacitor/core";

const StormpathStoreReview = registerPlugin("StormpathStoreReview", {
  web: () =>
    Promise.resolve({
      async requestReview() {
        return { ok: false };
      },
    }),
});

export { StormpathStoreReview };
