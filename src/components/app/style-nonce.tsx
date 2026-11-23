"use client";

import { setNonce } from "get-nonce";

/**
 * Dialogs lock page scrolling by injecting a small <style> tag (react-remove-scroll). The strict
 * CSP only allows styles carrying this request's nonce, so the nonce is handed to that library.
 */
export function StyleNonce({ nonce }: { nonce: string }) {
  if (nonce) setNonce(nonce);
  return null;
}
