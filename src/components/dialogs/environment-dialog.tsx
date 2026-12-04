"use client";

import * as React from "react";
import { toast } from "sonner";
import { CheckCircle2, Download, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { KeyValueTable } from "@/components/common/kv-table";
import { EnvColorPicker } from "@/components/common/env-color";
import { downloadJson, slugify } from "@/lib/download";
import { exportEnvironment } from "@/lib/importers";
import { buildVarMap } from "@/lib/variables";
import type { Variable } from "@/lib/types";
import { useWorkspace } from "@/store/workspace";
import { ImportDialog } from "./import-dialog";

/** Edit an environment's variables (or the globals when id === "globals"). */
export function EnvironmentDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const isGlobals = id === "globals";
  const env = useWorkspace((s) => s.environments.find((e) => e.id === id));
  const globals = useWorkspace((s) => s.globals);
  const activeId = useWorkspace((s) => s.activeEnvironmentId);
  const updateEnvironment = useWorkspace((s) => s.updateEnvironment);
  const setGlobals = useWorkspace((s) => s.setGlobals);
  const setActive = useWorkspace((s) => s.setActiveEnvironment);
  const [importOpen, setImportOpen] = React.useState(false);

  const envVariables = env?.variables;
  const variables = React.useMemo(() => (isGlobals ? globals : (envVariables ?? [])), [isGlobals, globals, envVariables]);
  const vars = React.useMemo(() => buildVarMap([{ scope: isGlobals ? "Global" : "Environment", variables }]), [variables, isGlobals]);

  if (!isGlobals && !env) return null;

  const setVariables = (v: Variable[]) => (isGlobals ? setGlobals(v) : updateEnvironment(id, { variables: v }));
  const name = isGlobals ? "Globals" : env!.name;

  const exportIt = (stripSecrets: boolean) => {
    downloadJson(exportEnvironment({ id, name, variables }, { stripSecrets }), `${slugify(name)}.environment.json`);
    toast.success(stripSecrets ? "Exported without secret values" : "Exported with secret values");
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] grid-rows-[auto_1fr_auto] sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {isGlobals ? (
              "Global variables"
            ) : (
              <Input
                value={env!.name}
                onChange={(e) => updateEnvironment(id, { name: e.target.value })}
                className="h-8 max-w-sm text-base font-semibold"
                aria-label="Environment name"
              />
            )}
            <span className="var-token text-[11px] font-medium" data-state={isGlobals ? "global" : "environment"}>
              {isGlobals ? "global scope" : "environment scope"}
            </span>
            {!isGlobals && <EnvColorPicker value={env!.color} onChange={(color) => updateEnvironment(id, { color })} />}
            {!isGlobals && activeId === id && (
              <span className="flex items-center gap-1 text-xs font-normal text-success">
                <CheckCircle2 className="size-3.5" /> Active
              </span>
            )}
          </DialogTitle>
          <DialogDescription>
            {isGlobals
              ? "Globals are available to every request. Environment and collection variables with the same name take precedence."
              : "Reference variables anywhere as {{NAME}}. Mark sensitive values as secret (key icon) to mask them on screen and when exporting."}{" "}
            Values are stored only in this browser.
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 overflow-auto pr-1">
          <KeyValueTable
            rows={variables}
            onChange={setVariables}
            vars={vars}
            secrets
            columnsId="variables"
            accent={isGlobals ? "global" : "environment"}
            descriptions={variables.some((v) => v.description)}
            keyPlaceholder="Variable"
            valuePlaceholder="Value"
            emptyHint="No variables yet."
          />
        </div>
        <DialogFooter className="flex-wrap gap-2 sm:justify-between">
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
              <Upload /> Import JSON
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm">
                  <Download /> Export
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuItem onClick={() => exportIt(true)}>Without secret values (safe to share)</DropdownMenuItem>
                <DropdownMenuItem onClick={() => exportIt(false)}>Including secret values</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <div className="flex gap-2">
            {!isGlobals && activeId !== id && (
              <Button variant="outline" onClick={() => setActive(id)}>
                Set active
              </Button>
            )}
            <Button onClick={onClose}>Done</Button>
          </div>
        </DialogFooter>
        <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} defaultKind="environment" defaultEnvTarget={isGlobals ? "globals" : id} />
      </DialogContent>
    </Dialog>
  );
}
