import {cleanup,fireEvent,render,screen} from '@testing-library/react'
import {afterEach,describe,it,expect,vi} from 'vitest'
import {OktaFieldTools} from './OktaFieldTools'
import {ConfigCanvasContext} from '../../context'

afterEach(cleanup)
describe('Okta field tools',()=>{
 it('preserves nested settings and omits secret fields from the form',()=>{
  const save=vi.fn()
  render(<ConfigCanvasContext.Provider value={{appId:'okta-identity',entityType:'apps'}}>
   <OktaFieldTools fieldKey="settingsJson" value='{"app":{"url":"before","enabled":true,"secret":"unshown"}}' onChange={save}/>
  </ConfigCanvasContext.Provider>)
  fireEvent.click(screen.getByText('Edit individual fields'))
  expect(screen.queryByDisplayValue('unshown')).toBeNull()
  fireEvent.change(screen.getByDisplayValue('before'),{target:{value:'after'}})
  expect(JSON.parse(save.mock.calls[0][0])).toEqual({app:{url:'after',enabled:true,secret:'unshown'}})
 })
 it('quotes a group rule value instead of interpreting it as an expression',()=>{
  const save=vi.fn()
  render(<ConfigCanvasContext.Provider value={{appId:'okta-identity',entityType:'group-rules'}}>
   <OktaFieldTools fieldKey="expression" value="" onChange={save}/>
  </ConfigCanvasContext.Provider>)
  fireEvent.click(screen.getByText('Build an exact match'))
  const value='QA "User"'
  fireEvent.change(screen.getByLabelText('Match value'),{target:{value}})
  fireEvent.click(screen.getByText('Use expression'))
  expect(save).toHaveBeenCalledWith('user.department == '+JSON.stringify(value))
 })
})
