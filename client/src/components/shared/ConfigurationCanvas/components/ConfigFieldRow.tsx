import React from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, Trash2, AlertCircle } from 'lucide-react';
import { ConfigFieldRowProps } from '../types';
import { FieldInput } from './FieldInputs';

/**
 * ConfigFieldRow - A single key-value row within a section
 *
 * Features:
 * - Label on left (fixed width, right-aligned)
 * - Input field on right (flexible width)
 * - Drag handle for reordering
 * - Delete button on hover
 * - Validation error display
 * - Help tooltip
 */
export const ConfigFieldRow: React.FC<ConfigFieldRowProps> = ({
  field,
  onChange,
  onDelete,
  error,
  readOnly = false,
  dragHandleProps,
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: field.id,
    data: {
      type: 'field',
      field,
      sectionId: dragHandleProps?.['data-section-id'],
    },
    disabled: readOnly,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const labelId = React.useId();

  return (
    <div
      ref={setNodeRef}
      data-canvas-field={field.id}
      tabIndex={-1}
      style={style}
      className={`
        group scroll-mt-32 focus-within:ring-2 focus-within:ring-primary/50
        grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-2 lg:flex lg:gap-3
        p-2
        rounded-md
        hover:bg-gray-50 dark:hover:bg-gray-700/50
        ${isDragging ? 'opacity-50 bg-amber-50 dark:bg-amber-900/20' : ''}
        ${error ? 'bg-red-50 dark:bg-red-900/10' : ''}
      `}
    >
      {/* Drag handle */}
      {!readOnly && (
        <button
          {...attributes}
          {...listeners}
          aria-label={`Move ${field.label}`}
          className="
            p-1.5 lg:mt-1
            lg:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100
            cursor-grab active:cursor-grabbing
            hover:bg-gray-200 dark:hover:bg-gray-600
            rounded
            transition-opacity
          "
        >
          <GripVertical className="w-4 h-4 text-gray-400" />
        </button>
      )}

      {/* Label */}
      <div className="col-start-2 row-start-1 min-w-0 pt-1 [overflow-wrap:anywhere] lg:w-40 lg:shrink-0 lg:pt-2">
        <span id={labelId} className="text-sm font-medium text-gray-700 dark:text-gray-300">
          {field.label}
          {(field.required || field.validation?.required) && (
            <span className="text-red-500 ml-0.5">*</span>
          )}
        </span>


      </div>

      {/* Input field (flexible width) */}
      <div className="col-span-full row-start-2 min-w-0 flex-1 [&_input]:min-w-0 [&_select]:max-w-full" role="group" aria-labelledby={labelId} aria-invalid={error ? true : undefined}
        aria-describedby={[field.helpText && labelId + '-help', error && labelId + '-error'].filter(Boolean).join(' ') || undefined}>
        <FieldInput
          field={field}
          value={field.value}
          onChange={onChange}
          error={error}
          disabled={readOnly || field.disabled}
        />

        {field.helpText && (
          <p id={labelId + '-help'} className="mt-1.5 text-xs leading-relaxed text-content-secondary [overflow-wrap:anywhere]">{field.helpText}</p>
        )}

        {/* Error message */}
        {error && (
          <div id={labelId + '-error'} className="flex items-center gap-1 mt-1 text-xs text-red-600 dark:text-red-400">
            <AlertCircle className="w-3 h-3" />
            {error}
          </div>
        )}
      </div>

      {/* Required fields cannot be removed to bypass validation. */}
      {!readOnly && !field.required && !field.validation?.required && (
        <button
          onClick={onDelete}
          className="
            p-1.5 lg:mt-1
            lg:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100
            text-gray-400 hover:text-red-500
            hover:bg-gray-200 dark:hover:bg-gray-600
            rounded
            transition-opacity
          "
          title="Delete field"
          aria-label={`Delete ${field.label}`}
        >
          <Trash2 className="w-4 h-4" />
        </button>
      )}
    </div>
  );
};

export default ConfigFieldRow;
