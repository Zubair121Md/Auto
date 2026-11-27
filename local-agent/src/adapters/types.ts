import type { Page } from "playwright";
import type { ApplyPacket } from "../api/backendClient.js";

export type AtsKind =
  | "greenhouse"
  | "lever"
  | "ashby"
  | "workday"
  | "smartrecruiters"
  | "generic";

export type FillResult = {
  ats: AtsKind;
  filled: string[];
  notes: string[];
};

export type AtsAdapter = {
  kind: AtsKind;
  match(url: string): boolean;
  /**
   * Optional: click through to the apply form.
   * May return a different Page if the ATS opens a popup/tab.
   */
  openApplyForm?(page: Page): Promise<void | Page>;
  fill(page: Page, packet: ApplyPacket): Promise<FillResult>;
};
