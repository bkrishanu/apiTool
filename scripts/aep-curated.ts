/**
 * AEP collections that Adobe documents as tutorials rather than OpenAPI specs, written by hand.
 * Every request here comes from the Experience League page linked in its `docsUrl`; nothing is invented.
 */
import { aepAuth, aepCollectionHeaders } from "../src/lib/aep";
import { stableId } from "../src/lib/openapi/convert";
import { paramsFromUrl } from "../src/lib/url";
import type { Collection, FolderItem, KeyValue, RequestItem } from "../src/lib/types";

const DLZ_SOURCE_DOCS = "https://experienceleague.adobe.com/en/docs/experience-platform/sources/api-tutorials/create/cloud-storage/data-landing-zone";
const DLZ_DESTINATION_DOCS = "https://experienceleague.adobe.com/en/docs/experience-platform/destinations/catalog/cloud-storage/data-landing-zone";
/** Fixed connection spec id of the Data Landing Zone source (from the source tutorial). */
const DLZ_SOURCE_CONNECTION_SPEC_ID = "26f526f2-58f4-4712-961d-e41bf1ccc0e8";

export interface CuratedCollection {
  slug: string;
  collection: Collection;
}

export function curatedCollections(): CuratedCollection[] {
  return [{ slug: "data-landing-zone", collection: dataLandingZone() }];
}

function dataLandingZone(): Collection {
  const id = "aep-data-landing-zone";
  const sid = (s: string) => stableId(`${id}|${s}`);
  const json = (key: string): KeyValue => ({ id: sid(`ct|${key}`), key: "Content-Type", value: "application/json", enabled: true });

  const req = (name: string, partial: Partial<RequestItem> & { url: string }): RequestItem => {
    const reqId = `req_${sid(name)}`;
    // query params mirror the URL; give them stable ids so regenerating keeps tabs valid
    const params = paramsFromUrl(partial.url, []).map((p, i) => ({ ...p, id: sid(`${name}|q${i}|${p.key}`) }));
    return {
      kind: "request",
      id: reqId,
      name,
      method: "GET",
      params,
      pathVariables: [],
      headers: [],
      auth: { type: "inherit" },
      body: { mode: "none", raw: "", rawLanguage: "json", formData: [], urlencoded: [] },
      captures: [],
      ...partial,
    };
  };
  const folder = (name: string, description: string, items: RequestItem[]): FolderItem => ({
    kind: "folder",
    id: `fld_${sid(name)}`,
    name,
    description,
    auth: { type: "inherit" },
    items,
  });

  const landingZone = "{{PLATFORM_GATEWAY}}/data/foundation/connectors/landingzone";
  const explore = "{{PLATFORM_GATEWAY}}/data/foundation/flowservice/connectionSpecs/{{DLZ_SOURCE_CONNECTION_SPEC_ID}}/explore";

  const source = folder(
    "DLZ Source",
    "Bring files from your Data Landing Zone into Experience Platform with the Flow Service API. Needs the **Manage Sources** access control permission.",
    [
      req("Retrieve a usable landing zone", {
        url: `${landingZone}?type=user_drop_zone`,
        headers: [json("lz")],
        description:
          "Returns your Data Landing Zone container (Azure: `containerName`, `containerTTL`; AWS: `dlzPath`, `dataTTL`, `dlzProvider`). Data is deleted automatically after seven days.",
        docsUrl: DLZ_SOURCE_DOCS,
      }),
      req("Retrieve Data Landing Zone credentials", {
        url: `${landingZone}/credentials?type=user_drop_zone`,
        headers: [json("cred")],
        description:
          "Returns the credentials for your landing zone. Azure: `containerName`, `SASToken`, `storageAccountName`, `SASUri` and `expiryDate`. AWS: `credentials` (`awsAccessKeyId`, `awsSecretAccessKey`, `awsSessionToken`), `dlzPath` and `expiryTime` (Unix time). If you don't refresh the SAS token before it expires, this call refreshes it automatically.",
        docsUrl: DLZ_SOURCE_DOCS,
      }),
      req("Update (refresh) Data Landing Zone credentials", {
        method: "POST",
        url: `${landingZone}/credentials?type=user_drop_zone&action=refresh`,
        headers: [json("refresh")],
        description: "`action=refresh` resets the credentials and returns a new `SASToken` and `SASUri`.",
        docsUrl: DLZ_SOURCE_DOCS,
      }),
      req("Explore landing zone file structure", {
        url: `${explore}?objectType=root`,
        description:
          "Lists the files and folders at the root of the landing zone. Use a returned `path` (e.g. `dlz-user-container/account.csv`) as `{{DLZ_FILE_PATH}}` in the next calls.",
        docsUrl: DLZ_SOURCE_DOCS,
      }),
      req("Preview file structure and contents", {
        url: `${explore}?objectType=file&object={{DLZ_FILE_PATH}}&fileType=delimited&preview=true`,
        description: "Returns the file's schema (column names and types) and sample data. `fileType` is `delimited`, `json` or `parquet`.",
        docsUrl: DLZ_SOURCE_DOCS,
      }),
      req("Auto-detect file properties (determineProperties)", {
        url: `${explore}?objectType=file&object={{DLZ_FILE_PATH}}&preview=true&determineProperties=true`,
        description:
          "Detects `fileType`, `compressionType` and `columnDelimiter` and returns them in `properties` along with the schema. Don't also pass the file properties as query parameters — that returns an error.",
        docsUrl: DLZ_SOURCE_DOCS,
      }),
      req("Create a source connection", {
        method: "POST",
        url: "{{PLATFORM_GATEWAY}}/data/foundation/flowservice/sourceConnections",
        headers: [json("sc")],
        body: {
          mode: "raw",
          rawLanguage: "json",
          raw: JSON.stringify(
            {
              name: "Data Landing Zone source connection",
              data: { format: "delimited" },
              params: { path: "{{DLZ_FILE_PATH}}" },
              connectionSpec: { id: "{{DLZ_SOURCE_CONNECTION_SPEC_ID}}", version: "1.0" },
            },
            null,
            2,
          ),
          formData: [],
          urlencoded: [],
        },
        captures: [{ id: sid("cap-sc"), enabled: true, variable: "DLZ_SOURCE_CONNECTION_ID", source: "body", path: "id", scope: "environment" }],
        description:
          "Creates a source connection for a landing zone file and returns its `id` (captured into `{{DLZ_SOURCE_CONNECTION_ID}}`), which the next step — creating a dataflow — needs.",
        docsUrl: DLZ_SOURCE_DOCS,
      }),
    ],
  );

  const destination = folder(
    "DLZ Destination",
    "Credentials for the Data Landing Zone **destination** container that Experience Platform exports files to. To set up the export itself, see the Flow Service tutorial for file-based destinations.",
    [
      req("Retrieve destination landing zone credentials", {
        url: `${landingZone}/credentials?type=dlz_destination`,
        headers: [json("dcred")],
        description:
          "`type=dlz_destination` selects the destination container. Azure returns `containerName`, `SASToken`, `SASUri` and `storageAccountName`; AWS returns `credentials`, `dlzPath`, `dlzProvider` and `expiryTime`. On AWS, run this again after `expiryTime` to refresh.",
        docsUrl: DLZ_DESTINATION_DOCS,
      }),
      req("Update (refresh) destination landing zone credentials", {
        method: "POST",
        url: `${landingZone}/credentials?type=dlz_destination&action=refresh`,
        headers: [json("drefresh")],
        description: "`action=refresh` resets the credentials and returns a new `SASToken` and `SASUri` (Azure). You can refresh at any time.",
        docsUrl: DLZ_DESTINATION_DOCS,
      }),
    ],
  );

  return {
    id,
    name: "Data Landing Zone (DLZ) API",
    description: [
      "Data Landing Zone is the cloud storage (Azure Blob or Amazon S3) that Experience Platform provisions for you.",
      "- **DLZ Source** — retrieve the landing zone and its credentials, explore and preview files, and create a source connection (Flow Service API).",
      "- **DLZ Destination** — retrieve or refresh the credentials of the destination container that audiences and datasets are exported to.",
      "",
      "Set `{{DLZ_FILE_PATH}}` (collection variable) to a file from *Explore landing zone file structure*. Files are deleted automatically after seven days.",
      "",
      "Sources:",
      `- [Connect Data Landing Zone to Experience Platform using the Flow Service API](${DLZ_SOURCE_DOCS})`,
      `- [Data Landing Zone destination](${DLZ_DESTINATION_DOCS})`,
    ].join("\n"),
    auth: aepAuth(),
    headers: aepCollectionHeaders((k) => sid(`h|${k}`), { sandbox: true }),
    variables: [
      {
        id: sid("v|spec"),
        key: "DLZ_SOURCE_CONNECTION_SPEC_ID",
        value: DLZ_SOURCE_CONNECTION_SPEC_ID,
        enabled: true,
        description: "Fixed connection spec id of the Data Landing Zone source",
      },
      {
        id: sid("v|path"),
        key: "DLZ_FILE_PATH",
        value: "dlz-user-container/data8.csv",
        enabled: true,
        description: "File in the landing zone, from “Explore landing zone file structure”",
      },
    ],
    readOnly: true,
    createdAt: 0,
    updatedAt: 0,
    items: [source, destination],
    source: { kind: "aep", slug: "data-landing-zone", specUrl: "", docsUrl: DLZ_SOURCE_DOCS },
  };
}
