import { toCurl } from "./curl";
import type { PreparedRequest } from "./prepare";

export const SNIPPET_LANGUAGES = [
  { id: "curl", label: "cURL", editor: "text" },
  { id: "fetch", label: "JavaScript – fetch", editor: "javascript" },
  { id: "axios", label: "Node.js – axios", editor: "javascript" },
  { id: "python", label: "Python – requests", editor: "text" },
  { id: "java", label: "Java – HttpClient", editor: "text" },
  { id: "go", label: "Go – net/http", editor: "text" },
  { id: "powershell", label: "PowerShell", editor: "text" },
] as const;

export type SnippetLanguage = (typeof SNIPPET_LANGUAGES)[number]["id"];

const str = (s: string) => JSON.stringify(s); // valid string literal for JS, Python, Java and Go

function psQuote(s: string): string {
  return `'${s.replace(/'/g, "''")}'`;
}

function headerValue(req: PreparedRequest, name: string): string | undefined {
  return req.headers.find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1];
}

function isJsonBody(req: PreparedRequest): boolean {
  if (req.body?.type !== "text") return false;
  if (!/json/i.test(headerValue(req, "content-type") ?? "")) return false;
  try {
    JSON.parse(req.body.text);
    return true;
  } catch {
    return false;
  }
}

function indentJson(text: string, pad: string): string {
  return JSON.stringify(JSON.parse(text), null, 2).replace(/\n/g, `\n${pad}`);
}

function fetchSnippet(req: PreparedRequest): string {
  const lines: string[] = [];
  const opts: string[] = [`  method: ${str(req.method)},`];
  const headers = req.headers.filter(([k]) => !(req.body?.type === "multipart" && k.toLowerCase() === "content-type"));
  if (headers.length) opts.push(`  headers: {\n${headers.map(([k, v]) => `    ${str(k)}: ${str(v)},`).join("\n")}\n  },`);
  if (req.body?.type === "text" && req.body.text !== "") {
    opts.push(isJsonBody(req) ? `  body: JSON.stringify(${indentJson(req.body.text, "  ")}),` : `  body: ${str(req.body.text)},`);
  } else if (req.body?.type === "multipart") {
    lines.push("const form = new FormData();");
    for (const p of req.body.parts) {
      lines.push(
        "value" in p
          ? `form.append(${str(p.name)}, ${str(p.value)});`
          : `form.append(${str(p.name)}, fileInput.files[0], ${str(p.fileName)}); // choose the file`,
      );
    }
    lines.push("");
    opts.push("  body: form,");
  } else if (req.body?.type === "base64") {
    opts.push("  body: fileBlob, // binary body: provide a Blob / Buffer");
  }
  lines.push(`const response = await fetch(${str(req.url)}, {\n${opts.join("\n")}\n});`);
  lines.push("", "console.log(response.status);", "console.log(await response.text());");
  return lines.join("\n");
}

function axiosSnippet(req: PreparedRequest): string {
  const lines = ['import axios from "axios";', ""];
  const cfg: string[] = [`  method: ${str(req.method.toLowerCase())},`, `  url: ${str(req.url)},`];
  const headers = req.headers.filter(([k]) => !(req.body?.type === "multipart" && k.toLowerCase() === "content-type"));
  if (headers.length) cfg.push(`  headers: {\n${headers.map(([k, v]) => `    ${str(k)}: ${str(v)},`).join("\n")}\n  },`);
  if (req.body?.type === "text" && req.body.text !== "") {
    cfg.push(isJsonBody(req) ? `  data: ${indentJson(req.body.text, "  ")},` : `  data: ${str(req.body.text)},`);
  } else if (req.body?.type === "multipart") {
    lines.push("const form = new FormData();");
    for (const p of req.body.parts) {
      lines.push(
        "value" in p
          ? `form.append(${str(p.name)}, ${str(p.value)});`
          : `form.append(${str(p.name)}, new Blob([fs.readFileSync(${str(p.fileName)})]), ${str(p.fileName)});`,
      );
    }
    lines.push("");
    cfg.push("  data: form,");
  } else if (req.body?.type === "base64") {
    cfg.push('  data: fs.readFileSync("file.bin"), // binary body');
  }
  lines.push(`const response = await axios.request({\n${cfg.join("\n")}\n  validateStatus: () => true,\n});`);
  lines.push("", "console.log(response.status, response.data);");
  return lines.join("\n");
}

function pythonSnippet(req: PreparedRequest): string {
  const lines = ["import requests", "", `url = ${str(req.url)}`];
  const headers = req.headers.filter(([k]) => !(req.body?.type === "multipart" && k.toLowerCase() === "content-type"));
  lines.push(headers.length ? `headers = {\n${headers.map(([k, v]) => `    ${str(k)}: ${str(v)},`).join("\n")}\n}` : "headers = {}");
  let extra = "";
  if (req.body?.type === "text" && req.body.text !== "") {
    lines.push(`payload = ${str(req.body.text)}`);
    extra = ', data=payload.encode("utf-8")';
  } else if (req.body?.type === "multipart") {
    const data = req.body.parts.filter((p) => "value" in p) as { name: string; value: string }[];
    const files = req.body.parts.filter((p) => !("value" in p)) as { name: string; fileName: string; contentType: string }[];
    lines.push(`data = {${data.map((p) => `${str(p.name)}: ${str(p.value)}`).join(", ")}}`);
    lines.push(`files = {${files.map((p) => `${str(p.name)}: (${str(p.fileName)}, open(${str(p.fileName)}, "rb"), ${str(p.contentType)})`).join(", ")}}`);
    extra = ", data=data, files=files";
  } else if (req.body?.type === "base64") {
    lines.push('payload = open("file.bin", "rb").read()  # binary body');
    extra = ", data=payload";
  }
  lines.push("", `response = requests.request(${str(req.method)}, url, headers=headers${extra})`, "", "print(response.status_code)", "print(response.text)");
  return lines.join("\n");
}

function javaSnippet(req: PreparedRequest): string {
  const lines = [
    "import java.net.URI;",
    "import java.net.http.HttpClient;",
    "import java.net.http.HttpRequest;",
    "import java.net.http.HttpResponse;",
    "",
    "HttpClient client = HttpClient.newHttpClient();",
  ];
  let publisher = "HttpRequest.BodyPublishers.noBody()";
  if (req.body?.type === "text" && req.body.text !== "") publisher = `HttpRequest.BodyPublishers.ofString(${str(req.body.text)})`;
  else if (req.body?.type === "base64") publisher = 'HttpRequest.BodyPublishers.ofFile(java.nio.file.Path.of("file.bin"))';
  else if (req.body?.type === "multipart")
    lines.push("// multipart/form-data: build the body with a library such as Apache HttpClient (see the cURL snippet for the parts)");
  const restricted = new Set(["host", "content-length", "connection"]);
  lines.push(
    "HttpRequest request = HttpRequest.newBuilder()",
    `    .uri(URI.create(${str(req.url)}))`,
    ...req.headers.filter(([k]) => !restricted.has(k.toLowerCase())).map(([k, v]) => `    .header(${str(k)}, ${str(v)})`),
    `    .method(${str(req.method)}, ${publisher})`,
    "    .build();",
    "",
    "HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());",
    "System.out.println(response.statusCode());",
    "System.out.println(response.body());",
  );
  return lines.join("\n");
}

function goSnippet(req: PreparedRequest): string {
  const hasText = req.body?.type === "text" && req.body.text !== "";
  const imports = ['"fmt"', '"io"', '"net/http"', ...(hasText ? ['"strings"'] : [])];
  const lines = ["package main", "", `import (\n${imports.map((i) => `\t${i}`).join("\n")}\n)`, "", "func main() {"];
  let bodyExpr = "nil";
  if (hasText) {
    const text = (req.body as { text: string }).text;
    lines.push(text.includes("`") ? `\tbody := strings.NewReader(${str(text)})` : `\tbody := strings.NewReader(\`${text}\`)`);
    bodyExpr = "body";
  } else if (req.body) {
    lines.push("\t// non-text body (multipart / binary): build an io.Reader for it");
  }
  lines.push(`\treq, err := http.NewRequest(${str(req.method)}, ${str(req.url)}, ${bodyExpr})`, "\tif err != nil {", "\t\tpanic(err)", "\t}");
  for (const [k, v] of req.headers) lines.push(`\treq.Header.Set(${str(k)}, ${str(v)})`);
  lines.push(
    "",
    "\tres, err := http.DefaultClient.Do(req)",
    "\tif err != nil {",
    "\t\tpanic(err)",
    "\t}",
    "\tdefer res.Body.Close()",
    "\tdata, _ := io.ReadAll(res.Body)",
    "\tfmt.Println(res.StatusCode)",
    "\tfmt.Println(string(data))",
    "}",
  );
  return lines.join("\n");
}

function powershellSnippet(req: PreparedRequest): string {
  const lines: string[] = [];
  const ct = headerValue(req, "content-type");
  const headers = req.headers.filter(([k]) => k.toLowerCase() !== "content-type" && k.toLowerCase() !== "host");
  lines.push(headers.length ? `$headers = @{\n${headers.map(([k, v]) => `    ${psQuote(k)} = ${psQuote(v)}`).join("\n")}\n}` : "$headers = @{}");
  const args = [`-Uri ${psQuote(req.url)}`, `-Method ${req.method}`, "-Headers $headers"];
  if (req.body?.type === "text" && req.body.text !== "") {
    lines.push(`$body = @'\n${req.body.text}\n'@`);
    args.push("-Body $body");
    if (ct) args.push(`-ContentType ${psQuote(ct)}`);
  } else if (req.body?.type === "multipart") {
    lines.push(
      `$form = @{\n${req.body.parts.map((p) => ("value" in p ? `    ${psQuote(p.name)} = ${psQuote(p.value)}` : `    ${psQuote(p.name)} = Get-Item ${psQuote(p.fileName)}`)).join("\n")}\n}`,
    );
    args.push("-Form $form");
  } else if (req.body?.type === "base64") {
    args.push("-InFile 'file.bin'");
    if (ct) args.push(`-ContentType ${psQuote(ct)}`);
  }
  lines.push("", `$response = Invoke-WebRequest ${args.join(" `\n    ")} \``, "    -SkipHttpErrorCheck", "", "$response.StatusCode", "$response.Content");
  return lines.join("\n");
}

export function generateSnippet(lang: SnippetLanguage, req: PreparedRequest): string {
  switch (lang) {
    case "curl":
      return toCurl(req);
    case "fetch":
      return fetchSnippet(req);
    case "axios":
      return axiosSnippet(req);
    case "python":
      return pythonSnippet(req);
    case "java":
      return javaSnippet(req);
    case "go":
      return goSnippet(req);
    case "powershell":
      return powershellSnippet(req);
  }
}
