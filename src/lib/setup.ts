/** Marker written by `npm run fresh-start` until the owner enters real showroom details in Settings. */
export const PLACEHOLDER_LEGAL_NAME = "YOUR LEGAL BUSINESS NAME";
export const needsSetup = (s: { legalName: string }) => s.legalName === PLACEHOLDER_LEGAL_NAME;
