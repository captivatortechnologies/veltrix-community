import { DriftDetector } from '../drift-detector'

jest.mock('../../../module/logger/logger.service', () => ({ loggerService: { error: jest.fn() } }))
jest.mock('../../../module/credential/credential.service', () => ({ decryptCredentialSecrets: (input: unknown) => input }))

const deployment = { appId:'sample', customerId:'org', canvasId:'canvas', historyId:'history',
  environmentId:'stage', triggeredById:'user', canvas:{ entityType:'rules', name:'Rule', toolType:'sample',
    sections:[{ name:'Edited', fields:[{ key:'name',value:'draft' }] }] } }
function fixture(result: unknown) {
  const clear = jest.fn()
  const detect = jest.fn().mockResolvedValue(result)
  const db = {
    appConfigurationType:{findFirst:async()=>({componentTypes:['sample']})},
    component:{findMany:async()=>[{id:'server',hostname:'sample.invalid',customerId:'org'}]},
    configurationCanvasHistory:{findUnique:async()=>({snapshot:{sections:[{name:'Original',fields:[{key:'name',value:'approved'}]}]}})},
    componentConnectivity:{findUnique:async()=>null},connectivityProvider:{findFirst:async()=>null},
    credential:{findFirst:async()=>({id:'cred'})},tag:{findUniqueOrThrow:async()=>({id:'stage'})},user:{findFirst:async()=>null},
    driftRecord:{updateMany:clear},
  }
  return { detector:new DriftDetector(db as never,()=>({driftDetect:detect} as never)), clear, detect }
}

describe('Incident verification',()=>{
  it.each([
    { hasDrift:false, diffs:[], checked:false },
    { hasDrift:true, diffs:[] },
    { hasDrift:false, diffs:[{field:'target',expected:'reachable',actual:'unreachable',severity:'critical'}] },
  ])('preserves open incidents when verification is inconclusive',async result=>{
    const {detector,clear}=fixture(result)
    await expect(detector.detectForDeployment(deployment)).rejects.toThrow('Could not verify')
    expect(clear).not.toHaveBeenCalled()
  })

  it('compares the frozen snapshot and clears only this canvas in this environment',async()=>{
    const {detector,clear,detect}=fixture({hasDrift:false,diffs:[]})
    await detector.detectForDeployment(deployment)
    const input=detect.mock.calls[0][0]
    expect(input.canvas.items[0].fields.name).toBe('approved')
    expect(input.deployedConfig.items).toEqual(input.canvas.items)
    expect(clear).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({
      canvasId:'canvas',environmentId:'stage',customerId:'org',componentId:'server',isResolved:false,
    })}))
  })
})
