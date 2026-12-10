"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown, ArrowUp, GripVertical, Plus, X } from "lucide-react";
import { Button, linkClasses } from "@/components/ui/Button";
import { FieldError, Textarea } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";

interface StepInputProps {
  steps: string[];
  onUpdate: (index: number, value: string) => void;
  onAdd: () => void;
  onRemove: (index: number) => void;
  onMove: (from: number, to: number) => void;
  submitted: boolean;
}

interface StepRowProps {
  id: string;
  index: number;
  total: number;
  value: string;
  invalid: boolean;
  onUpdate: (index: number, value: string) => void;
  onRemove: (index: number) => void;
  onMove: (from: number, to: number) => void;
}

function StepRow({ id, index, total, value, invalid, onUpdate, onRemove, onMove }: StepRowProps) {
  const t = useTranslations();
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`grid grid-cols-[2.25rem_minmax(0,1fr)_auto] items-start gap-2 ${
        isDragging ? "bg-paper relative z-10 opacity-80 shadow-lg" : ""
      }`}
    >
      <span className="font-display text-step-number text-tomato pt-2.5 lining-nums">
        {index + 1}
      </span>
      <Textarea
        value={value}
        onChange={(e) => onUpdate(index, e.target.value)}
        placeholder={t("stepPlaceholder")}
        aria-label={`${t("steps")} ${index + 1}`}
        aria-invalid={invalid || undefined}
        rows={3}
      />
      {total > 1 ? (
        <div className="flex items-start gap-1">
          <Button
            ref={setActivatorNodeRef}
            variant="ghost"
            icon
            className="cursor-grab touch-none"
            aria-label={t("dragStep", { n: index + 1 })}
            {...attributes}
            {...listeners}
          >
            <Icon icon={GripVertical} />
          </Button>
          <div className="hidden flex-col gap-1 md:flex">
            <Button
              variant="ghost"
              icon
              disabled={index === 0}
              onClick={() => onMove(index, index - 1)}
              aria-label={t("moveStepUp", { n: index + 1 })}
            >
              <Icon icon={ArrowUp} />
            </Button>
            <Button
              variant="ghost"
              icon
              disabled={index === total - 1}
              onClick={() => onMove(index, index + 1)}
              aria-label={t("moveStepDown", { n: index + 1 })}
            >
              <Icon icon={ArrowDown} />
            </Button>
          </div>
          <Button
            variant="ghost"
            icon
            onClick={() => onRemove(index)}
            aria-label={t("removeStepRow", { n: index + 1 })}
          >
            <Icon icon={X} />
          </Button>
        </div>
      ) : (
        <span />
      )}
    </div>
  );
}

let nextId = 0;
const newId = () => `step-${nextId++}`;

export function StepInput({ steps, onUpdate, onAdd, onRemove, onMove, submitted }: StepInputProps) {
  const t = useTranslations();
  const missing = submitted && steps.filter((s) => s.trim()).length === 0;
  // Stable ids for dnd-kit, kept in lockstep with `steps` (which only changes via the callbacks below).
  const [ids, setIds] = useState(() => steps.map(newId));
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const move = (from: number, to: number) => {
    if (from === to || to < 0 || to >= ids.length) return;
    const next = [...ids];
    next.splice(to, 0, next.splice(from, 1)[0]);
    setIds(next);
    onMove(from, to);
  };

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over) return;
    move(ids.indexOf(String(active.id)), ids.indexOf(String(over.id)));
  };

  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-display text-title">{t("steps")}</h2>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          {steps.map((step, i) => (
            <StepRow
              key={ids[i]}
              id={ids[i]}
              index={i}
              total={steps.length}
              value={step}
              invalid={missing}
              onUpdate={onUpdate}
              onRemove={(idx) => {
                setIds(ids.filter((_, j) => j !== idx));
                onRemove(idx);
              }}
              onMove={move}
            />
          ))}
        </SortableContext>
      </DndContext>
      {missing ? <FieldError>{t("requiredStep")}</FieldError> : null}
      <button
        type="button"
        onClick={() => {
          setIds([...ids, newId()]);
          onAdd();
        }}
        className={`${linkClasses} cursor-pointer self-start py-1`}
      >
        <Icon icon={Plus} size={18} />
        {t("addStep")}
      </button>
    </section>
  );
}
