"use server";

import { revalidatePath } from "next/cache";
import { todayIn } from "@/lib/dates";
import { guard } from "@/server/action";
import { requireSessionForAction } from "@/server/auth/session";
import { deleteCreditScore, saveCreditScore, type CreditScoreForm } from "@/server/data/f1/credit";
import {
  deleteDoc,
  saveDoc,
  saveF1Profile,
  type DocForm,
  type F1ProfileForm,
} from "@/server/data/f1/documents";
import { deleteFunding, saveFunding, type FundingForm } from "@/server/data/f1/i20";
import { deletePaystub, savePaystub, type PaystubForm } from "@/server/data/f1/paystubs";
import {
  deleteRemittance,
  saveRemittance,
  type RemittanceForm,
} from "@/server/data/f1/remittances";
import { markRuleVerified, saveRule, type RuleForm } from "@/server/data/f1/rules";
import { deleteStay, saveStay, setChecklistItem, type StayForm } from "@/server/data/f1/tax";
import {
  addTermFromDefaults,
  deleteTuitionBill,
  saveTuitionBill,
  type TermDefaultsForm,
  type TuitionBillForm,
} from "@/server/data/f1/tuition";
import {
  deleteAuthorization,
  deleteShift,
  deleteTerm,
  saveAuthorization,
  saveShift,
  saveTerm,
  type AuthorizationForm,
  type ShiftForm,
  type TermForm,
} from "@/server/data/f1/work";

/** Every F-1 action needs a session; afterwards the whole hub is re-rendered. */
function f1Action(fn: (today: string) => Promise<unknown>) {
  return guard(async () => {
    const { user } = await requireSessionForAction();
    await fn(todayIn(user.timezone));
    revalidatePath("/f1", "layout");
  });
}

export const saveRuleAction = async (key: string, form: RuleForm) =>
  f1Action((today) => saveRule(key, form, today));
export const markRuleVerifiedAction = async (key: string) =>
  f1Action((today) => markRuleVerified(key, today));

export const saveRemittanceAction = async (id: string | null, form: RemittanceForm) =>
  f1Action(() => saveRemittance(id, form));
export const deleteRemittanceAction = async (id: string) => f1Action(() => deleteRemittance(id));

export const saveShiftAction = async (id: string | null, form: ShiftForm) =>
  f1Action(() => saveShift(id, form));
export const deleteShiftAction = async (id: string) => f1Action(() => deleteShift(id));
export const saveTermAction = async (id: string | null, form: TermForm) =>
  f1Action(() => saveTerm(id, form));
export const deleteTermAction = async (id: string) => f1Action(() => deleteTerm(id));
export const saveAuthorizationAction = async (id: string | null, form: AuthorizationForm) =>
  f1Action(() => saveAuthorization(id, form));
export const deleteAuthorizationAction = async (id: string) =>
  f1Action(() => deleteAuthorization(id));

export const savePaystubAction = async (id: string | null, form: PaystubForm) =>
  f1Action(() => savePaystub(id, form));
export const deletePaystubAction = async (id: string) => f1Action(() => deletePaystub(id));

export const saveTuitionBillAction = async (id: string | null, form: TuitionBillForm) =>
  f1Action(() => saveTuitionBill(id, form));
export const deleteTuitionBillAction = async (id: string) => f1Action(() => deleteTuitionBill(id));
export const addTermFromDefaultsAction = async (form: TermDefaultsForm) =>
  f1Action(() => addTermFromDefaults(form));

export const saveFundingAction = async (id: string | null, form: FundingForm) =>
  f1Action(() => saveFunding(id, form));
export const deleteFundingAction = async (id: string) => f1Action(() => deleteFunding(id));

export const saveDocAction = async (id: string | null, form: DocForm) =>
  f1Action(() => saveDoc(id, form));
export const deleteDocAction = async (id: string) => f1Action(() => deleteDoc(id));
export const saveF1ProfileAction = async (form: F1ProfileForm) =>
  f1Action(() => saveF1Profile(form));

export const saveCreditScoreAction = async (id: string | null, form: CreditScoreForm) =>
  f1Action(() => saveCreditScore(id, form));
export const deleteCreditScoreAction = async (id: string) => f1Action(() => deleteCreditScore(id));

export const saveStayAction = async (id: string | null, form: StayForm) =>
  f1Action(() => saveStay(id, form));
export const deleteStayAction = async (id: string) => f1Action(() => deleteStay(id));
export const setChecklistItemAction = async (year: number, item: string, done: boolean) =>
  f1Action(() => setChecklistItem(year, item, done));
