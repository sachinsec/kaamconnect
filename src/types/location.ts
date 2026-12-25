/** User-entered location hints. These are not an official administrative directory. */
export type IndianLocationDraft = {
  city: string;
  district: string;
  state: string;
  pincode: string;
};

export type IndianLocationSelection = IndianLocationDraft;
