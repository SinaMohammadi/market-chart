/**
 * Every canvas call of four charts (dark and light, pixel ratios 1 and 2, right to left), recorded before the
 * canvas style settings existed: the number of calls and the SHA-256 of the log. Do not regenerate it to make a
 * test pass; a failing test prints the new values.
 */
export const CANVAS_DEFAULT_RENDER: Readonly<
  Record<string, { readonly calls: number; readonly sha256: string }>
> = {
  'dark, ratio 1': {
    calls: 1429,
    sha256: '26250daa8f2cf679752f56b8676ad6afada81bbda177e0c19dcaeb8d923caf77',
  },
  'light, ratio 1': {
    calls: 1429,
    sha256: '4dd2210632514864d146986ab88e2b1dfd3f7c1b8c24b63e8f14bed733bb5fb0',
  },
  'dark, ratio 2': {
    calls: 1429,
    sha256: '8808880e62036afc383b13ce7b0d5c9e5dd3b3e09fd8c7102de8fcb3b541d122',
  },
  'light, ratio 2, rtl': {
    calls: 1429,
    sha256: 'ad57962c73992fc6d562c09f32d1135f3eb9af2fbf87863dc757e46c0d5f0a6d',
  },
};
