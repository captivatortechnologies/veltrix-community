import type { FieldInputProps } from '../../types'
import { RemoteObjectField } from './RemoteObjectField'
export function RemoteSelectField(props: FieldInputProps<string>) {
  return (
    <RemoteObjectField
      {...props}
      single
      value={typeof props.value === 'string' && props.value ? [props.value] : []}
      onChange={(items) => props.onChange(items[0] ?? '')}
    />
  )
}
