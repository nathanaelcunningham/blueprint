import { nanoid } from "nanoid"

export type IdKind =
  | "doc"
  | "svc"
  | "evt"
  | "sub"
  | "prt"
  | "tbl"
  | "col"
  | "nte"
  | "lnk"
  | "rte"
  | "str"

export function newId(kind: IdKind): string {
  return `${kind}_${nanoid(10)}`
}
