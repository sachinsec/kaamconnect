"use client";

import { useEffect } from "react";
import { getFirebaseAnalytics, getFirebaseAuth, getFirebaseFirestore, getFirebaseStorage } from "@/lib/firebase/client";

export function FirebaseAnalytics() {
  useEffect(() => {
    getFirebaseAuth();
    getFirebaseFirestore();
    getFirebaseStorage();
    void getFirebaseAnalytics();
  }, []);
  return null;
}
