import React from 'react'

export interface DescriptionListItem {
  label: React.ReactNode
  value: React.ReactNode
}

export interface DescriptionListProps {
  items: DescriptionListItem[]
  columns?: 1 | 2 | 3
}

const COLUMN_CLASS: Record<NonNullable<DescriptionListProps['columns']>, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-1 sm:grid-cols-2',
  3: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3',
}

const EMPTY_VALUE = '—'

function isEmpty(value: React.ReactNode): boolean {
  return value === null || value === undefined || value === '' || value === false
}

/** Label and value pairs, e.g. the properties of a record. An empty value shows as a dash. */
export const DescriptionList: React.FC<DescriptionListProps> = ({ items, columns = 2 }) => (
  <dl className={`grid gap-x-6 gap-y-4 ${COLUMN_CLASS[columns]}`}>
    {items.map((item, index) => (
      <div key={index} className="min-w-0">
        <dt className="text-xs font-medium uppercase tracking-wider text-content-tertiary">{item.label}</dt>
        <dd className="mt-1 break-words text-sm text-content-primary">
          {isEmpty(item.value) ? EMPTY_VALUE : item.value}
        </dd>
      </div>
    ))}
  </dl>
)
