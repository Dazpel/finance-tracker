// Merchant prefixes too generic to learn a stable category from (Square/POS
// passthroughs, bare payments, transfers, refunds). Centralized here so both
// the correction-lookup layer and categorize.ts consult one source of truth.
// The word boundary keeps real merchants that merely start with these letters
// ('Squarespace', 'Postmates', 'Poshmark', 'Paymentus') learnable.
export const GENERIC_MERCHANT = /^(sq|pos|payments?|transfers?|refunds?)\b/i;

// Person-to-person apps: one name covers dinners, rent and gifts, so a correction
// says nothing about the next payment. 'PayPal *Netflix' names a real merchant and
// stays learnable.
export const PEER_PAYMENT_APP = /^(venmo|zelle|cash app|paypal(?!\s*\*))\b/i;
