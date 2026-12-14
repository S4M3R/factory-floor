"use client";

import { Guest } from "@/lib/workspace";
import Floor from "../floor";

export default function PublicEditor() {
  return (
    <Guest.Provider value={true}>
      <Floor />
    </Guest.Provider>
  );
}
