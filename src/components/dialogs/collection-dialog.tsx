"use client";

import * as React from "react";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { KeyValueTable } from "@/components/common/kv-table";
import { ReadOnlyNotice } from "./read-only-notice";
import { AuthEditor } from "@/components/request/auth-editor";
import { useVarMap } from "@/hooks/use-vars";
import { COMMON_HEADERS, headerValueSuggestions } from "@/lib/header-names";
import { useRuntime } from "@/store/runtime";
import { useWorkspace } from "@/store/workspace";

export function CollectionDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const userCol = useWorkspace((s) => s.collections.find((c) => c.id === id));
  const aepCol = useRuntime((s) => s.aepCollections[id]);
  const update = useWorkspace((s) => s.updateCollection);
  const vars = useVarMap(id);
  const col = userCol ?? aepCol;
  if (!col) return null;
  const ro = !!col.readOnly;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {col.name}
            {ro && (
              <span className="flex items-center gap-1 text-xs font-normal text-muted-foreground">
                <Lock className="size-3" /> read-only template
              </span>
            )}
          </DialogTitle>
          <DialogDescription>Settings here apply to every request in the collection unless a folder or request overrides them.</DialogDescription>
        </DialogHeader>
        {ro && <ReadOnlyNotice collection={col} onForked={onClose} />}
        <Tabs defaultValue="auth" className="min-h-0 flex-1 gap-3 overflow-hidden">
          <TabsList variant="line" className="gap-3">
            <TabsTrigger value="overview" className="flex-none text-xs">
              Overview
            </TabsTrigger>
            <TabsTrigger value="auth" className="flex-none text-xs">
              Authorization
            </TabsTrigger>
            <TabsTrigger value="headers" className="flex-none text-xs">
              Headers
            </TabsTrigger>
            <TabsTrigger value="variables" className="flex-none text-xs">
              Variables
            </TabsTrigger>
          </TabsList>
          <div className="min-h-0 overflow-auto pr-1">
            <TabsContent value="overview" className="mt-0 flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="col-name">Name</Label>
                <Input id="col-name" value={col.name} readOnly={ro} onChange={(e) => update(id, { name: e.target.value })} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="col-desc">Description</Label>
                <Textarea
                  id="col-desc"
                  value={col.description ?? ""}
                  readOnly={ro}
                  onChange={(e) => update(id, { description: e.target.value })}
                  className="min-h-28"
                />
              </div>
              {col.source && (
                <p className="text-xs text-muted-foreground">
                  Generated from the official{" "}
                  <a className="text-primary hover:underline" href={col.source.docsUrl} target="_blank" rel="noreferrer noopener">
                    Adobe API reference
                  </a>
                  {col.source.specUrl && (
                    <>
                      {" "}
                      (
                      <a className="text-primary hover:underline" href={col.source.specUrl} target="_blank" rel="noreferrer noopener">
                        OpenAPI spec
                      </a>
                      )
                    </>
                  )}
                  .
                </p>
              )}
            </TabsContent>
            <TabsContent value="auth" className="mt-0">
              <AuthEditor auth={col.auth} onChange={(auth) => update(id, { auth })} vars={vars} collection={col} allowInherit={false} readOnly={ro} />
            </TabsContent>
            <TabsContent value="headers" className="mt-0 flex flex-col gap-2">
              <p className="text-xs text-muted-foreground">Sent with every request in this collection. A request header with the same name wins.</p>
              <KeyValueTable
                columnsId="headers"
                rows={col.headers}
                vars={vars}
                keySuggestions={COMMON_HEADERS}
                valueSuggestions={headerValueSuggestions}
                readOnly={ro}
                onChange={ro ? undefined : (headers) => update(id, { headers })}
              />
            </TabsContent>
            <TabsContent value="variables" className="mt-0 flex flex-col gap-2">
              <p className="text-xs text-muted-foreground">
                <span className="var-token font-medium" data-state="collection">
                  Collection variables
                </span>{" "}
                are overridden by the active environment’s variables with the same name.
              </p>
              <KeyValueTable
                rows={col.variables}
                vars={vars}
                secrets
                columnsId="variables"
                accent="collection"
                readOnly={ro}
                onChange={ro ? undefined : (variables) => update(id, { variables })}
                emptyHint="No collection variables."
              />
            </TabsContent>
          </div>
        </Tabs>
        <DialogFooter>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
