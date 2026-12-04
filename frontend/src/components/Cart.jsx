import { useState } from 'react'

export default function Cart({ items = [], onUpdateQty, onChangeUnit, onRemove, onClear }) {
  const [quantityDrafts, setQuantityDrafts] = useState({})
  const total = items.reduce((sum, item) => sum + parseFloat(item.price) * item.qty, 0)
  const totalDiscount = items.reduce((sum, item) => sum + (item.lineDiscount || 0), 0)

  if (items.length === 0) {
    return (
      <div className="pos-card text-center py-12">
        <p className="text-4xl mb-2">🛒</p>
        <p className="text-gray-500 text-lg">Cart is empty</p>
        <p className="text-gray-400 text-sm mt-1">Search and select products to add</p>
      </div>
    )
  }

  return (
    <div className="pos-card overflow-hidden">
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-semibold text-gray-700">Cart ({items.length} items)</h3>
        <button
          onClick={onClear}
          className="text-sm text-red-500 hover:text-red-700 px-3 py-1.5 hover:bg-red-50 rounded-lg"
        >
          Clear All
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200 bg-gray-50">
              <th className="text-left py-2 px-2 font-medium text-gray-600">Product</th>
              <th className="text-right py-2 px-2 font-medium text-gray-600">Price</th>
              <th className="text-center py-2 px-2 font-medium text-gray-600 w-40">Qty</th>
              <th className="text-right py-2 px-2 font-medium text-gray-600">Disc</th>
              <th className="text-right py-2 px-2 font-medium text-gray-600">Subtotal</th>
              <th className="text-center py-2 px-2 font-medium text-gray-600 w-10"></th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const key = item.key || item.id
              const unitLabel = item.unit_label || item.base_unit || ''
              const allowDecimal = !!item.allow_decimal
              const subtotal = parseFloat(item.price) * item.qty
              const unitOptions = Array.isArray(item.units) ? item.units.filter((u) => u && (u.label || u.id != null)) : []
              const canChangeUnit = unitOptions.length > 1 && typeof onChangeUnit === 'function'
              const currentUnit = String(item.unit_id || item.unit_label || '')
              const unitControl = canChangeUnit ? (
                <select
                  value={currentUnit}
                  onChange={(e) => onChangeUnit(key, e.target.value)}
                  className="h-8 px-1.5 border border-gray-300 rounded-lg text-xs bg-white text-gray-600 focus:outline-none focus:ring-2 focus:ring-[#6C63FF]"
                  title="Change selling unit"
                >
                  {unitOptions.map((u) => {
                    const val = String(u.id || u.label)
                    return <option key={val} value={val}>{u.label}</option>
                  })}
                </select>
              ) : (unitLabel ? <span className="text-xs text-gray-500">{unitLabel}</span> : null)
              return (
                <tr key={key} className="border-b border-gray-100 hover:bg-gray-50">
                  <td className="py-2 px-2">
                    <p className="font-medium text-gray-800">{item.name}</p>
                    <p className="text-xs text-gray-400">{item.barcode || unitLabel}</p>
                  </td>
                  <td className="text-right py-2 px-2 font-medium text-gray-700">
                    {item.effectiveUnitPrice && Math.abs(item.effectiveUnitPrice - parseFloat(item.price)) > 0.01
                      ? <><span className="line-through text-gray-400 text-xs">Rs. {parseFloat(item.price).toFixed(2)}</span><br /><span className="text-[#6C63FF]">Rs. {item.effectiveUnitPrice.toFixed(2)}</span></>
                      : `Rs. ${parseFloat(item.price).toFixed(2)}`}
                    {unitLabel && <span className="block text-[10px] text-gray-400 font-normal">per {unitLabel}</span>}
                  </td>
                  <td className="py-2 px-2">
                    <div className="flex items-center justify-center gap-1">
                      <button
                        onClick={() => {
                          const step = allowDecimal ? 0.1 : 1
                          const min = allowDecimal ? 0.001 : 1
                          onUpdateQty(key, Math.max(min, Number((Number(item.qty) - step).toFixed(3))))
                        }}
                        className="w-9 h-9 flex items-center justify-center bg-gray-100 hover:bg-gray-200 active:bg-gray-300 rounded-lg text-lg font-bold transition-colors"
                      >
                        −
                      </button>
                      <input
                        type="number"
                        value={quantityDrafts[key] !== undefined ? quantityDrafts[key] : item.qty}
                        onChange={(e) => {
                          const v = e.target.value
                          setQuantityDrafts((prev) => ({ ...prev, [key]: v }))
                          const nextQty = parseFloat(v)
                          if (v !== '' && Number.isFinite(nextQty) && nextQty > 0) onUpdateQty(key, nextQty)
                        }}
                        onBlur={() => setQuantityDrafts((prev) => {
                          const next = { ...prev }
                          delete next[key]
                          return next
                        })}
                        min={allowDecimal ? '0.001' : '1'}
                        step={allowDecimal ? '0.001' : '1'}
                        className="w-20 h-9 px-2 text-center border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#6C63FF]"
                      />
                      <button
                        onClick={() => {
                          const step = allowDecimal ? 0.1 : 1
                          onUpdateQty(key, Number((Number(item.qty) + step).toFixed(3)))
                        }}
                        className="w-9 h-9 flex items-center justify-center bg-gray-100 hover:bg-gray-200 active:bg-gray-300 rounded-lg text-lg font-bold transition-colors"
                      >
                        +
                      </button>
                      {unitControl}
                    </div>
                    {Number(item.unit_factor) > 1 && (
                      <p className="text-[10px] text-gray-400 text-center mt-0.5">
                        = {Number((item.qty * Number(item.unit_factor)).toFixed(3))} {item.base_unit || 'pcs'} total
                      </p>
                    )}
                  </td>
                  <td className="text-right py-2 px-2 text-green-600 text-xs font-medium">
                    {item.lineDiscount > 0 ? `-Rs. ${item.lineDiscount.toFixed(2)}` : '-'}
                  </td>
                  <td className="text-right py-2 px-2 font-semibold text-gray-800">
                    Rs. {(subtotal - (item.lineDiscount || 0)).toFixed(2)}
                  </td>
                  <td className="text-center py-2 px-2">
                    <button
                      onClick={() => onRemove(key)}
                      className="w-9 h-9 flex items-center justify-center text-red-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <div className="flex justify-between items-center mt-3 pt-3 border-t border-gray-200">
        <span className="text-lg font-bold text-gray-800">Total:</span>
        <div className="text-right">
          {totalDiscount > 0 && <p className="text-xs text-green-600">Discount: -Rs. {totalDiscount.toFixed(2)}</p>}
          <span className="text-2xl font-bold text-[#6C63FF]">Rs. {(total - totalDiscount).toFixed(2)}</span>
        </div>
      </div>
    </div>
  )
}
