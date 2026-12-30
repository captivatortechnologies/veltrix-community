import type { FieldInputProps } from '../../types'
import { RemoteObjectField } from './RemoteObjectField'
export function RemoteMultiSelectField(props: FieldInputProps<string[]>) {
  return <RemoteObjectField {...props} value={Array.isArray(props.value) ? props.value : []} />
}
