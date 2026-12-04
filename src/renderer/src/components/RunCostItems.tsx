import { NumberInput, Table } from '@mantine/core'
import type { CostItem } from '../../../shared/runCostItems.mjs'
import { itemName, type ItemDrafts, type NumberDraft } from '../utils/itemCostEditor'

export function RunCostItems({rows,drafts,change,threads}:{
  rows:CostItem[]; drafts:ItemDrafts; threads?:boolean
  change:(key:string,field:'quantity'|'price',value:NumberDraft)=>void
}) {
  if (!rows.length) return null
  return <Table verticalSpacing={5} horizontalSpacing="xs">
    <Table.Thead><Table.Tr><Table.Th>{threads?'Thread':'Advanced costs'}</Table.Th><Table.Th>Recorded</Table.Th>
      <Table.Th>{threads?'Per map':'Quantity'}</Table.Th><Table.Th>Price each</Table.Th></Table.Tr></Table.Thead>
    <Table.Tbody>{rows.map(row=>{
      const name=itemName(row), unit=row.unit==='divine'?'d':'c'
      const draft=drafts[row.key]
      return <Table.Tr key={row.key}><Table.Td>{name}</Table.Td><Table.Td>{row.quantity} × {row.price}{unit}</Table.Td>
        <Table.Td>{row.perMap ? row.quantity+(threads?'':' / map') : <NumberInput aria-label={name+' quantity'} size="xs" w={96}
          min={0} max={row.limit} allowDecimal={false} suffix=" / run" value={draft?.quantity ?? row.quantity} onChange={v=>change(row.key,'quantity',v)}/>}</Table.Td>
        <Table.Td><NumberInput aria-label={name+' price each'} size="xs" w={90} min={0} max={1e9} suffix={unit}
          value={draft?.price ?? row.price} onChange={v=>change(row.key,'price',v)}/></Table.Td></Table.Tr>
    })}</Table.Tbody>
  </Table>
}
