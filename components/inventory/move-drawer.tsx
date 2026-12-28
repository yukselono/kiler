"use client";

/** "Nereye taşındı?" çekmecesi: kayıtlı konumlardan biri ya da burada adı yazılan yeni konum. Tek kayıt ve toplu taşımada ortak. */
import { useState } from "react";
import { openLocationAction } from "@/app/(app)/envanter/actions";
import { Field, NativeSelect, SwitchRow, TextInput } from "@/components/app/form";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import type { ActionResult } from "@/lib/actions/result";

const NONE = "__none__";
const NEW = "__new__";

export interface MoveTarget {
  /** Yeni konumsa önce onu açar; konumsuz bırakılıyorsa null */
  resolve: () => Promise<ActionResult<string | null>>;
  /** Yeni açılan konumun adı */
  created: string | null;
}

export function MoveDrawer({ open, onOpenChange, ...body }: { open: boolean; onOpenChange: (open: boolean) => void } & BodyProps) {
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent data-testid="move-drawer">{open ? <Body {...body} /> : null}</DrawerContent>
    </Drawer>
  );
}

interface BodyProps {
  title: string;
  locations: { id: string; name: string }[];
  /** Kaydın şimdiki konumu; konumsuzsa null. Toplu taşımada verilmez, hedef bilinçli seçilir. */
  current?: string | null;
  pending: boolean;
  onMove: (target: MoveTarget) => void;
}

function Body({ title, locations, current, pending, onMove }: BodyProps) {
  const [target, setTarget] = useState(locations.length === 0 ? NEW : current === undefined ? "" : (current ?? NONE));
  const [name, setName] = useState("");
  const [cold, setCold] = useState(false);
  const isNew = target === NEW;
  const created = name.trim();

  function submit() {
    if (!isNew) return onMove({ created: null, resolve: async () => ({ ok: true, data: target === NONE ? null : target }) });
    onMove({ created, resolve: () => openLocationAction({ name: created, heated: !cold }) });
  }

  return (
    <form
      className="mx-auto w-full max-w-md overflow-y-auto"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <DrawerHeader>
        <DrawerTitle>{title}</DrawerTitle>
      </DrawerHeader>
      <div className="space-y-4 px-4">
        <NativeSelect
          aria-label="Yeni konum"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          {...(current === undefined ? { placeholder: "Konum seçin" } : {})}
          options={[
            ...locations.map((l) => ({ value: l.id, label: l.name })),
            { value: NEW, label: "+ Yeni konum ekle…" },
            { value: NONE, label: current === undefined ? "Konum yok (konumsuz bırak)" : "Konum yok" },
          ]}
        />
        {isNew ? (
          <>
            <Field label="Konumun adı" htmlFor="new-location-name">
              <TextInput id="new-location-name" autoFocus maxLength={60} autoComplete="off" enterKeyHint="done" placeholder="Ör. Mutfak alt dolap" value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <SwitchRow label="Kışın ısıtılmıyor" description="Balkon, depo, garaj gibi. Donma uyarıları buna göre gelir." checked={cold} onCheckedChange={setCold} />
          </>
        ) : null}
      </div>
      <DrawerFooter>
        <Button type="submit" className="h-12" disabled={pending || !target || (isNew && !created)} data-testid="move-confirm">
          {pending ? "Taşınıyor…" : isNew ? "Konumu ekle ve taşı" : "Taşı"}
        </Button>
      </DrawerFooter>
    </form>
  );
}
