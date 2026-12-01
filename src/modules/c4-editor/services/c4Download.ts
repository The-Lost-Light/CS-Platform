import { type C4Node, type C4Relationship, serializeC4File } from "@modules/c4-model";
import { downloadJson } from "@shared/downloadJson";

/** Browser adapter; serialization itself stays usable without a DOM. */
export function downloadC4Model(nodes: C4Node[], relationships: C4Relationship[]) {
  downloadJson("c4-model.json", serializeC4File(nodes, relationships));
}
