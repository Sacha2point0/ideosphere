import AppKit
// The same three ellipses and centre as public/atom.svg, drawn at each icon size.
let folder=URL(fileURLWithPath:CommandLine.arguments[1])
for size in [16,32,128,256,512] {
 for scale in [1,2]{
    let n=size*scale
    let image=NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:n,pixelsHigh:n,bitsPerSample:8,samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
    let ctx=NSGraphicsContext(bitmapImageRep:image)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current=ctx
    let c=ctx.cgContext
    c.scaleBy(x:CGFloat(n)/1024,y:CGFloat(n)/1024)
    NSColor(srgbRed:0.14,green:0,blue:0.17,alpha:1).setFill()
    NSBezierPath(roundedRect:NSRect(x:85,y:85,width:854,height:854),xRadius:192,yRadius:192).fill()
    c.translateBy(x:512,y:512)
    let ink=NSColor(srgbRed:0.92,green:0.59,blue:1,alpha:1)
    for angle in [27,-33,-93]{
      c.saveGState();c.rotate(by:CGFloat(angle) * .pi / 180)
      ink.setStroke()
      let ring=NSBezierPath(ovalIn:NSRect(x:-329,y:-132,width:658,height:264))
      ring.lineWidth=n<=32 ? 48:38
      ring.stroke()
      c.restoreGState()
    }
    NSColor(srgbRed:0.47,green:1,blue:0.82,alpha:1).setFill()
    NSBezierPath(ovalIn:NSRect(x:-51,y:-51,width:102,height:102)).fill()
    NSGraphicsContext.restoreGraphicsState()
    let filename="icon_\(size)x\(size)"+(scale==2 ? "@2x":"")+".png"
    try image.representation(using:.png,properties:[:])!.write(to:folder.appendingPathComponent(filename))
 }
}
