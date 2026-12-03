import { newId } from "./id";
import type { FolderItem, KeyValue, RequestItem, TreeItem } from "./types";

export function findItem(items: TreeItem[], id: string): TreeItem | undefined {
  for (const item of items) {
    if (item.id === id) return item;
    if (item.kind === "folder") {
      const found = findItem(item.items, id);
      if (found) return found;
    }
  }
  return undefined;
}

/** Folders from the root down to (not including) the item. `undefined` if not found. */
export function findAncestors(items: TreeItem[], id: string, trail: FolderItem[] = []): FolderItem[] | undefined {
  for (const item of items) {
    if (item.id === id) return trail;
    if (item.kind === "folder") {
      const found = findAncestors(item.items, id, [...trail, item]);
      if (found) return found;
    }
  }
  return undefined;
}

export function mapItem(items: TreeItem[], id: string, fn: (item: TreeItem) => TreeItem): TreeItem[] {
  return items.map((item) => {
    if (item.id === id) return fn(item);
    if (item.kind === "folder") {
      const next = mapItem(item.items, id, fn);
      return next === item.items ? item : { ...item, items: next };
    }
    return item;
  });
}

export function removeItem(items: TreeItem[], id: string): { items: TreeItem[]; removed?: TreeItem } {
  let removed: TreeItem | undefined;
  const walk = (list: TreeItem[]): TreeItem[] => {
    const out: TreeItem[] = [];
    for (const item of list) {
      if (item.id === id) {
        removed = item;
        continue;
      }
      out.push(item.kind === "folder" ? { ...item, items: walk(item.items) } : item);
    }
    return out;
  };
  const next = walk(items);
  return { items: removed ? next : items, removed };
}

/** Insert into `parentId` (null = root) at `index` (default: end). */
export function insertItem(items: TreeItem[], parentId: string | null, item: TreeItem, index?: number): TreeItem[] {
  if (parentId === null) {
    const copy = [...items];
    copy.splice(index ?? copy.length, 0, item);
    return copy;
  }
  return items.map((it) => {
    if (it.kind !== "folder") return it;
    if (it.id === parentId) {
      const copy = [...it.items];
      copy.splice(index ?? copy.length, 0, item);
      return { ...it, items: copy };
    }
    return { ...it, items: insertItem(it.items, parentId, item, index) };
  });
}

/** Locate the container and index of an item. */
export function locate(items: TreeItem[], id: string, parentId: string | null = null): { parentId: string | null; index: number } | undefined {
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.id === id) return { parentId, index: i };
    if (item.kind === "folder") {
      const found = locate(item.items, id, item.id);
      if (found) return found;
    }
  }
  return undefined;
}

export function isDescendant(items: TreeItem[], ancestorId: string, id: string): boolean {
  const ancestor = findItem(items, ancestorId);
  if (!ancestor || ancestor.kind !== "folder") return false;
  return !!findItem(ancestor.items, id);
}

function cloneKvs<T extends KeyValue>(list: T[]): T[] {
  return list.map((x) => ({ ...x, id: newId() }));
}

export function cloneRequest(req: RequestItem, keepId = false): RequestItem {
  const copy: RequestItem = structuredClone(req);
  if (!keepId) copy.id = newId("req");
  copy.params = cloneKvs(copy.params);
  copy.headers = cloneKvs(copy.headers);
  copy.pathVariables = cloneKvs(copy.pathVariables);
  copy.captures = copy.captures.map((c) => ({ ...c, id: newId() }));
  copy.body.formData = cloneKvs(copy.body.formData);
  copy.body.urlencoded = cloneKvs(copy.body.urlencoded);
  return copy;
}

/** Deep clone with fresh ids (used for duplicate / fork). */
export function cloneTree(items: TreeItem[]): TreeItem[] {
  return items.map((item) =>
    item.kind === "folder" ? { ...structuredClone({ ...item, items: [] }), id: newId("fld"), items: cloneTree(item.items) } : cloneRequest(item),
  );
}

export function countRequests(items: TreeItem[]): number {
  let n = 0;
  for (const item of items) n += item.kind === "folder" ? countRequests(item.items) : 1;
  return n;
}

export function flattenRequests(items: TreeItem[], trail: string[] = []): { request: RequestItem; path: string[] }[] {
  const out: { request: RequestItem; path: string[] }[] = [];
  for (const item of items) {
    if (item.kind === "folder") out.push(...flattenRequests(item.items, [...trail, item.name]));
    else out.push({ request: item, path: trail });
  }
  return out;
}

export function filterTree(items: TreeItem[], query: string): TreeItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  const out: TreeItem[] = [];
  for (const item of items) {
    if (item.kind === "folder") {
      if (item.name.toLowerCase().includes(q)) out.push(item);
      else {
        const children = filterTree(item.items, q);
        if (children.length) out.push({ ...item, items: children });
      }
    } else if (item.name.toLowerCase().includes(q) || item.url.toLowerCase().includes(q) || item.method.toLowerCase() === q) {
      out.push(item);
    }
  }
  return out;
}
