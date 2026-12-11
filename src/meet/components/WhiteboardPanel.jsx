import React, { useEffect, useRef, useState, useCallback } from "react";
import {
  PenTool,
  Minus,
  Square,
  Circle,
  ArrowUpRight,
  Type,
  Eraser,
  Undo2,
  Redo2,
  Trash2,
  Lock,
  X,
} from "lucide-react";

const COLORS = ["#0F172A", "#155E75", "#0891B2", "#DC2626", "#16A34A", "#D97706", "#7C3AED"];

function drawOp(ctx, op, w, h) {
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = op.tool === "eraser" ? Math.max(12, (op.size || 3) * 4) : op.size || 3;
  ctx.strokeStyle = op.tool === "eraser" ? "#FFFFFF" : op.color || "#155E75";
  ctx.fillStyle = op.color || "#155E75";

  if ((op.tool === "pen" || op.tool === "eraser") && Array.isArray(op.points) && op.points.length > 0) {
    ctx.beginPath();
    ctx.moveTo(op.points[0].x * w, op.points[0].y * h);
    for (let i = 1; i < op.points.length; i++) {
      ctx.lineTo(op.points[i].x * w, op.points[i].y * h);
    }
    ctx.stroke();
  } else if (op.tool === "line") {
    ctx.beginPath();
    ctx.moveTo((op.x1 || 0) * w, (op.y1 || 0) * h);
    ctx.lineTo((op.x2 || 0) * w, (op.y2 || 0) * h);
    ctx.stroke();
  } else if (op.tool === "rect") {
    const x = (op.x1 || 0) * w;
    const y = (op.y1 || 0) * h;
    ctx.strokeRect(x, y, (op.x2 || 0) * w - x, (op.y2 || 0) * h - y);
  } else if (op.tool === "circle") {
    const x1 = (op.x1 || 0) * w;
    const y1 = (op.y1 || 0) * h;
    const x2 = (op.x2 || 0) * w;
    const y2 = (op.y2 || 0) * h;
    const rx = Math.abs(x2 - x1) / 2;
    const ry = Math.abs(y2 - y1) / 2;
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (op.tool === "arrow") {
    const x1 = (op.x1 || 0) * w;
    const y1 = (op.y1 || 0) * h;
    const x2 = (op.x2 || 0) * w;
    const y2 = (op.y2 || 0) * h;
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const headLen = 14;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
    ctx.stroke();
  } else if (op.tool === "text" && op.text) {
    ctx.font = `600 ${Math.max(14, (op.size || 3) * 5)}px sans-serif`;
    ctx.fillText(op.text, (op.x1 || 0) * w, (op.y1 || 0) * h);
  }
  ctx.restore();
}

export default function WhiteboardPanel({
  ops,
  isHost,
  canEdit,
  mt,
  onSendOp,
  onUndo,
  onRedo,
  onClear,
  onClose,
}) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const [tool, setTool] = useState("pen");
  const [color, setColor] = useState("#155E75");
  const [size, setSize] = useState(3);
  const [draftOp, setDraftOp] = useState(null);
  const [textInputPos, setTextInputPos] = useState(null); // { x, y } normalized
  const [textValue, setTextValue] = useState("");
  const drawingRef = useRef(false);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, w, h);
    for (const op of ops) {
      drawOp(ctx, op, w, h);
    }
    if (draftOp) {
      drawOp(ctx, draftOp, w, h);
    }
  }, [ops, draftOp]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const resize = () => {
      const rect = container.getBoundingClientRect();
      canvas.width = Math.max(300, Math.floor(rect.width));
      canvas.height = Math.max(240, Math.floor(rect.height));
      redraw();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);
    return () => ro.disconnect();
  }, [redraw]);

  useEffect(() => {
    redraw();
  }, [redraw]);

  const getNormPoint = (e) => {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handlePointerDown = (e) => {
    if (!canEdit) return;
    const pt = getNormPoint(e);
    if (tool === "text") {
      setTextInputPos(pt);
      setTextValue("");
      return;
    }
    drawingRef.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const id = `wb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    if (tool === "pen" || tool === "eraser") {
      setDraftOp({ id, tool, color, size, points: [pt] });
    } else {
      setDraftOp({ id, tool, color, size, x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y });
    }
  };

  const handlePointerMove = (e) => {
    if (!drawingRef.current || !draftOp) return;
    const pt = getNormPoint(e);
    if (draftOp.tool === "pen" || draftOp.tool === "eraser") {
      setDraftOp((prev) =>
        prev ? { ...prev, points: [...(prev.points || []), pt].slice(0, 1200) } : null
      );
    } else {
      setDraftOp((prev) => (prev ? { ...prev, x2: pt.x, y2: pt.y } : null));
    }
  };

  const finishStroke = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    if (draftOp) {
      onSendOp(draftOp);
      setDraftOp(null);
    }
  };

  const commitText = (e) => {
    e.preventDefault();
    if (!textInputPos || !textValue.trim()) {
      setTextInputPos(null);
      return;
    }
    onSendOp({
      id: `wb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      tool: "text",
      color,
      size,
      x1: textInputPos.x,
      y1: textInputPos.y,
      text: textValue.trim(),
    });
    setTextInputPos(null);
    setTextValue("");
  };

  const toolButtons = [
    { id: "pen", label: mt.wbPen, Icon: PenTool },
    { id: "line", label: mt.wbLine, Icon: Minus },
    { id: "rect", label: mt.wbRect, Icon: Square },
    { id: "circle", label: mt.wbCircle, Icon: Circle },
    { id: "arrow", label: mt.wbArrow, Icon: ArrowUpRight },
    { id: "text", label: mt.wbText, Icon: Type },
    { id: "eraser", label: mt.wbEraser, Icon: Eraser },
  ];

  return (
    <div
      style={{ backgroundColor: "#FFFFFF", color: "#0F172A", lineHeight: 1.35 }}
      className="flex flex-col h-full rounded-2xl overflow-hidden border border-slate-700 shadow-2xl"
    >
      {/* Toolbar */}
      <div className="bg-[#0F172A] text-white px-3 py-2 flex items-center justify-between gap-2 flex-wrap border-b border-slate-800 shrink-0">
        <div dir="ltr" className="flex items-center gap-1 flex-wrap">
          {toolButtons.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              disabled={!canEdit}
              onClick={() => setTool(id)}
              title={label}
              className={`p-2 rounded-lg text-xs transition-colors disabled:opacity-40 ${
                tool === id ? "bg-[#0891B2] text-white" : "bg-slate-800 hover:bg-slate-700 text-slate-200"
              }`}
            >
              <Icon className="w-4 h-4" />
            </button>
          ))}

          {/* Color Palette */}
          <div className="flex items-center gap-1 px-2 border-x border-slate-700 mx-1">
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                disabled={!canEdit}
                onClick={() => setColor(c)}
                className={`w-5 h-5 rounded-full border-2 ${
                  color === c ? "border-[#A5F3FC] scale-110" : "border-slate-600"
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>

          <input
            type="range"
            min="1"
            max="12"
            disabled={!canEdit}
            value={size}
            onChange={(e) => setSize(Number(e.target.value))}
            className="w-16 accent-[#0891B2]"
          />

          <button
            type="button"
            disabled={!canEdit}
            onClick={onUndo}
            title={mt.wbUndo}
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 disabled:opacity-40"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={!canEdit}
            onClick={onRedo}
            title={mt.wbRedo}
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 disabled:opacity-40"
          >
            <Redo2 className="w-4 h-4" />
          </button>
          {isHost && (
            <button
              type="button"
              onClick={onClear}
              title={mt.wbClear}
              className="p-2 rounded-lg bg-red-900/60 hover:bg-red-800 text-red-200"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onClose}
          title={mt.close}
          className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {!canEdit && (
        <div
          style={{ backgroundColor: "#FFFBEB", color: "#92400E" }}
          className="border-b border-amber-200 px-3 py-1.5 text-xs flex items-center gap-1.5 shrink-0"
        >
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span>{mt.wbLockedNotice}</span>
        </div>
      )}

      {/* Drawing Surface — inline #FFFFFF prevents global .dark .bg-white override */}
      <div
        ref={containerRef}
        style={{ backgroundColor: "#FFFFFF" }}
        className="relative flex-1 min-h-[220px] overflow-hidden"
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          className={`w-full h-full touch-none block ${canEdit ? "cursor-crosshair" : "cursor-default"}`}
        />

        {textInputPos && (
          <form
            onSubmit={commitText}
            className="absolute z-20 border-2 border-[#0891B2] rounded-lg p-1.5 shadow-lg flex items-center gap-1"
            style={{
              backgroundColor: "#FFFFFF",
              color: "#0F172A",
              left: `${Math.min(62, textInputPos.x * 100)}%`,
              top: `${Math.min(78, textInputPos.y * 100)}%`,
            }}
          >
            <input
              autoFocus
              type="text"
              value={textValue}
              onChange={(e) => setTextValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setTextInputPos(null);
              }}
              placeholder={mt.wbText}
              style={{ backgroundColor: "#FFFFFF", color: "#0F172A", minHeight: "auto" }}
              className="px-2 py-1 text-xs border border-slate-300 rounded w-36 focus:outline-none"
            />
            <button
              type="submit"
              className="px-2 py-1 rounded bg-[#155E75] text-white text-xs font-semibold"
            >
              {mt.save}
            </button>
            <button
              type="button"
              onClick={() => setTextInputPos(null)}
              className="p-1 rounded hover:bg-slate-100 text-slate-500"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
