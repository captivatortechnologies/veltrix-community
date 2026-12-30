import React, { useState, useRef, useEffect } from 'react';
import {
  Save,
  Download,
  Upload,
  Undo2,
  Redo2,
  CheckCircle,
  AlertCircle,
  ChevronDown,
  FileJson,
  FileText,
  FileCode,
  Pencil,
} from 'lucide-react';
import { CanvasToolbarProps, ExportFormat } from '../types';

export const CanvasToolbar: React.FC<CanvasToolbarProps> = ({
  title,
  readOnly,
  onCheck,
  configName,
  onConfigNameChange,
  onSave,
  onCancel,
  onExport,
  onUpload,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
  isSaving = false,
  isDirty = false,
  validationResult,
  className = '',
}) => {
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [isEditingName, setIsEditingName] = useState(false);
  const [editedName, setEditedName] = useState(configName || '');
  const exportButton = useRef<HTMLButtonElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Sync edited name when configName prop changes
  useEffect(() => {
    if (!isEditingName) {
      setEditedName(configName || '');
    }
  }, [configName, isEditingName]);

  // Focus input when entering edit mode
  useEffect(() => {
    if (isEditingName && nameInputRef.current) {
      nameInputRef.current.focus();
      nameInputRef.current.select();
    }
  }, [isEditingName]);

  const handleNameSubmit = () => {
    const trimmedName = editedName.trim();
    if (trimmedName && trimmedName !== configName) {
      onConfigNameChange?.(trimmedName);
    } else {
      setEditedName(configName || '');
    }
    setIsEditingName(false);
  };

  const handleNameKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleNameSubmit();
    } else if (e.key === 'Escape') {
      setEditedName(configName || '');
      setIsEditingName(false);
    }
  };

  const exportOptions: { format: ExportFormat; label: string; icon: React.ReactNode }[] = [
    { format: 'json', label: 'JSON', icon: <FileJson className="w-4 h-4" /> },
    { format: 'yaml', label: 'YAML', icon: <FileText className="w-4 h-4" /> },
    { format: 'conf', label: '.conf (Splunk)', icon: <FileCode className="w-4 h-4" /> },
  ];

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUpload(file);
    }
    // Reset input
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const hasErrors = validationResult && !validationResult.isValid;
  const errorCount = validationResult?.errors.length ?? 0;

  const action = 'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-border bg-surface-raised px-3 text-sm font-medium text-content-primary hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50';

  return (
    <div className={`space-y-3 border-b border-border bg-surface-raised px-3 py-4 sm:px-5 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {isEditingName ? (
            <input ref={nameInputRef} type="text" value={editedName}
              aria-label="Configuration name" placeholder="Enter configuration name"
              className="min-h-10 w-full min-w-0 rounded-lg border border-primary bg-surface-raised px-3 text-base font-medium sm:w-80"
              onChange={event => setEditedName(event.target.value)} onBlur={handleNameSubmit} onKeyDown={handleNameKeyDown} />
          ) : (
            <>
              <h2 className="text-xl font-semibold text-content-primary [overflow-wrap:anywhere]">{configName || title}</h2>
              {onConfigNameChange && !readOnly && (
                <button type="button" title="Rename this configuration" onClick={() => setIsEditingName(true)}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2 text-sm text-content-secondary hover:bg-surface-hover">
                  <Pencil size={14} aria-hidden /> Rename
                </button>
              )}
            </>
          )}
        </div>
        <div role="status" className="flex flex-wrap items-center gap-2 text-xs">
          {isDirty && <span className="rounded-full bg-warning-subtle px-2.5 py-1 text-warning-subtle-foreground">Unsaved changes</span>}
          {validationResult && (hasErrors ? (
            <span className="inline-flex items-center gap-1 text-danger"><AlertCircle size={15} aria-hidden />{errorCount} {errorCount === 1 ? 'error' : 'errors'}</span>
          ) : (
            <span className="inline-flex items-center gap-1 text-success"><CheckCircle size={15} aria-hidden />Fields valid</span>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {!readOnly && onUndo && <button type="button" title="Undo" className={action} onClick={onUndo} disabled={!canUndo}><Undo2 size={16} /></button>}
          {!readOnly && onRedo && <button type="button" title="Redo" className={action} onClick={onRedo} disabled={!canRedo}><Redo2 size={16} /></button>}
          {!readOnly && <>
            <input ref={fileInputRef} type="file" accept=".json,.yaml,.yml,.conf,.ini" onChange={handleFileSelect} className="hidden" />
            <button type="button" className={action} disabled={isSaving} onClick={() => fileInputRef.current?.click()}><Upload size={15} aria-hidden />Upload</button>
          </>}
          <div className="relative" onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget)) setShowExportMenu(false);
          }} onKeyDown={event => {
            if (event.key === 'Escape' && showExportMenu) {
              setShowExportMenu(false);
              exportButton.current?.focus();
            }
          }}>
            <button type="button" ref={exportButton} aria-expanded={showExportMenu} className={action}
              onClick={() => setShowExportMenu(!showExportMenu)}>
              <Download size={15} aria-hidden /> Export <ChevronDown size={13} aria-hidden />
            </button>
            {showExportMenu && (
              <div className={`absolute z-30 mt-1 w-44 rounded-lg border border-border bg-surface-raised p-1 shadow-lg ${readOnly ? 'left-0' : 'right-0'}`}>
                {exportOptions.map(option => (
                  <button type="button" key={option.format} className="flex min-h-10 w-full items-center gap-2 rounded-md px-3 text-sm hover:bg-surface-hover"
                    onClick={() => { onExport(option.format); setShowExportMenu(false); exportButton.current?.focus(); }}>
                    {option.icon}{option.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={action} onClick={onCancel} disabled={isSaving}>{readOnly ? 'Close' : 'Cancel'}</button>
          {onCheck && !readOnly && <button type="button" className={action} onClick={onCheck} disabled={isSaving}>Check fields</button>}
          {!readOnly && <button type="button" onClick={onSave} disabled={isSaving}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60">
            <Save size={16} aria-hidden />{isSaving ? 'Saving…' : 'Save'}
          </button>}
        </div>
      </div>
    </div>
  );
};

export default CanvasToolbar;
