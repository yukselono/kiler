"use client";

import { DoorOpen, Trash2 } from "lucide-react";
import { useState } from "react";
import { deleteHouseholdAction, leaveHouseholdAction } from "@/app/(app)/ayarlar/hesap/actions";
import { Field, TextInput } from "@/components/app/form";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "./confirm-dialog";
import { SectionTitle } from "./settings-header";
import { useAction } from "./use-action";

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLocaleLowerCase("tr-TR");

/** Haneden ayrılma ve haneyi silme */
export function HouseholdDangerZone({
  householdId,
  householdName,
  isOwner,
  soleOwner,
  memberCount,
}: {
  householdId: string;
  householdName: string;
  isOwner: boolean;
  soleOwner: boolean;
  memberCount: number;
}) {
  const [dialog, setDialog] = useState<"leave" | "delete" | null>(null);
  const [typed, setTyped] = useState("");
  const leave = useAction();
  const remove = useAction();
  const nameOk = norm(typed) !== "" && norm(typed) === norm(householdName);

  return (
    <section aria-labelledby="danger-title">
      <SectionTitle id="danger-title">Hane: {householdName}</SectionTitle>
      <div className="space-y-4 rounded-2xl border border-destructive/30 bg-card p-4">
        <div className="space-y-2">
          <p className="text-sm">
            <span className="font-medium">Haneden ayrıl.</span> Bu haneye erişiminiz sona erer; hane ve verisi diğer
            üyelerde kalır.
          </p>
          {soleOwner ? (
            <p className="text-sm text-muted-foreground">
              {memberCount > 1
                ? "Hanenin tek sahibi sizsiniz. Ayrılmadan önce Üyeler sayfasından başka bir üyeyi sahip yapın."
                : "Hanenin tek üyesi sizsiniz. Haneyi kullanmayacaksanız aşağıdan silebilirsiniz."}
            </p>
          ) : null}
          <Button
            type="button"
            variant="outline"
            className="h-12 w-full gap-2"
            disabled={soleOwner || leave.pending}
            onClick={() => setDialog("leave")}
          >
            <DoorOpen aria-hidden /> Haneden ayrıl
          </Button>
        </div>

        {isOwner ? (
          <div className="space-y-2 border-t pt-4">
            <p className="text-sm">
              <span className="font-medium">Haneyi sil.</span> Kişiler, konumlar, stok ve tarihler, planlar, alışveriş
              listesi, siparişler, uyarılar, üyelikler ve davetler kalıcı olarak silinir. Önce verinizi dışa aktarmak
              isteyebilirsiniz.
            </p>
            <Button
              type="button"
              variant="destructive"
              className="h-12 w-full gap-2"
              disabled={remove.pending}
              onClick={() => {
                setTyped("");
                setDialog("delete");
              }}
            >
              <Trash2 aria-hidden /> Haneyi sil
            </Button>
          </div>
        ) : null}
      </div>

      <ConfirmDialog
        open={dialog === "leave"}
        onOpenChange={(o) => setDialog(o ? "leave" : null)}
        title={`${householdName} hanesinden ayrılınsın mı?`}
        description="Yeniden katılmak için bir sahibin sizi tekrar davet etmesi gerekir."
        confirmLabel="Ayrıl"
        destructive
        pending={leave.pending}
        onConfirm={() => leave.run(() => leaveHouseholdAction(householdId))}
      />
      <ConfirmDialog
        open={dialog === "delete"}
        onOpenChange={(o) => setDialog(o ? "delete" : null)}
        title="Hane kalıcı olarak silinsin mi?"
        description={
          <>
            Bu işlem geri alınamaz{memberCount > 1 ? `; ${memberCount - 1} üyenin de erişimi sona erer` : ""}. Onaylamak
            için hane adını yazın: <span className="font-semibold text-foreground">{householdName}</span>
          </>
        }
        confirmLabel="Haneyi kalıcı olarak sil"
        destructive
        pending={remove.pending}
        confirmDisabled={!nameOk}
        onConfirm={() => {
          if (nameOk) remove.run(() => deleteHouseholdAction({ householdId, confirmName: typed }));
        }}
      >
        <Field label="Hane adı" htmlFor="delete-confirm">
          <TextInput
            id="delete-confirm"
            value={typed}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder={householdName}
            onChange={(e) => setTyped(e.target.value)}
          />
        </Field>
      </ConfirmDialog>
    </section>
  );
}
