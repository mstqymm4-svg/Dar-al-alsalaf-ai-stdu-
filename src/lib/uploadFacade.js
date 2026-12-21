/**
 * uploadFacade — unified upload entry point.
 *
 * Delegates directly to the local Firebase/Express upload adapter
 * (`src/api/appClient.js`) and returns normalized `{ file_url, url }`.
 */
import { appClient } from "@/api/appClient";

export const uploads = {
  /**
   * @param {Object} p
   * @param {File} p.file
   * @param {"covers"|"pdfs"|"videos"|"avatars"|"misc"} [p.kind]
   * @returns {Promise<{file_url: string, url: string}>}
   */
  async upload({ file }) {
    const res = await appClient.integrations.Core.UploadPublicFile({ file });
    return { file_url: res.file_url, url: res.file_url };
  },
};