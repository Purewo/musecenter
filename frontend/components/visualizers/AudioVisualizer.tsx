
import React, { useRef, useEffect } from 'react';

export type VisualizerMode = 'spectrum' | 'wave' | 'circle';

interface AudioVisualizerProps {
    analyser: AnalyserNode | null;
    isPlaying: boolean;
    mode?: VisualizerMode;
    className?: string;
    width?: number;
    height?: number;
}

export const AudioVisualizer: React.FC<AudioVisualizerProps> = ({ 
    analyser, 
    isPlaying, 
    mode = 'spectrum', 
    className,
    width = 600,
    height = 200
}) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const animationRef = useRef<number>(0);

    useEffect(() => {
        if (!canvasRef.current) return;
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        // Configuration
        const bufferLength = analyser ? analyser.frequencyBinCount : 64; // Default to 64 for simulation
        const dataArray = new Uint8Array(bufferLength);

        const draw = () => {
            animationRef.current = requestAnimationFrame(draw);

            // Get Data or Simulate
            if (analyser) {
                if (mode === 'wave') {
                    analyser.getByteTimeDomainData(dataArray);
                } else {
                    analyser.getByteFrequencyData(dataArray);
                }
            } else if (isPlaying) {
                // --- SIMULATION MODE (Fake Data for CORS blocked audio) ---
                // Generate smooth random noise to make it look alive
                for(let i=0; i<bufferLength; i++) {
                    // Create a "wave" effect with randomness
                    const noise = Math.random() * 30;
                    if (mode === 'wave') {
                        dataArray[i] = 128 + Math.sin(Date.now() / 200 + i / 5) * 20 + noise; 
                    } else {
                        // Spectrum simulation: Bass heavy (lower indices)
                        const base = Math.max(0, 200 - i * 3); 
                        const flicker = Math.random() * 50;
                        // Smooth transition from previous frame would be better, but simple random is okay for now
                        dataArray[i] = Math.max(0, Math.min(255, base + flicker));
                    }
                }
            } else {
                // Idle state: decay to zero
                for(let i=0; i<bufferLength; i++) {
                    dataArray[i] = Math.max(0, dataArray[i] * 0.9); // Simple decay
                }
            }

            // Clear
            ctx.clearRect(0, 0, canvas.width, canvas.height);

            // 1. Spectrum Mode (Classic Bars)
            if (mode === 'spectrum') {
                const barWidth = (canvas.width / 60) * 1.5; 
                let barHeight;
                let x = 0;
                
                // Use fewer bars for aesthetics
                const renderCount = 40;
                const step = Math.floor(bufferLength / renderCount) || 1;

                for (let i = 0; i < renderCount; i++) {
                    const val = dataArray[i * step] || 0; 
                    // Scale height
                    barHeight = (val / 255) * canvas.height;
                    
                    // Gradient based on height
                    const gradient = ctx.createLinearGradient(0, canvas.height - barHeight, 0, canvas.height);
                    gradient.addColorStop(0, 'rgba(255, 255, 255, 0.8)');
                    gradient.addColorStop(1, 'rgba(255, 255, 255, 0.1)');
                    
                    ctx.fillStyle = gradient;
                    // Rounded top bars
                    ctx.beginPath();
                    ctx.roundRect(x, canvas.height - barHeight, barWidth - 2, barHeight, [4, 4, 0, 0]);
                    ctx.fill();

                    x += barWidth;
                }
            }

            // 2. Wave Mode (Starry)
            else if (mode === 'wave') {
                ctx.lineWidth = 3;
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
                ctx.beginPath();

                const sliceWidth = canvas.width * 1.0 / bufferLength;
                let x = 0;

                for (let i = 0; i < bufferLength; i++) {
                    const v = dataArray[i] / 128.0;
                    const y = v * canvas.height / 2;

                    if (i === 0) ctx.moveTo(x, y);
                    else ctx.lineTo(x, y);

                    x += sliceWidth;
                }

                ctx.lineTo(canvas.width, canvas.height / 2);
                ctx.stroke();
            }

            // 3. Circular Mode (Vinyl/Disc)
            else if (mode === 'circle') {
                const centerX = canvas.width / 2;
                const centerY = canvas.height / 2;
                const radius = Math.min(centerX, centerY) - 20;
                
                const bars = 60;
                // If simulating, wrap around the buffer
                const step = Math.floor(bufferLength / bars) || 1;
                
                ctx.lineCap = 'round';

                for (let i = 0; i < bars; i++) {
                    const dataIndex = (i * step) % bufferLength;
                    const val = dataArray[dataIndex] || 0;
                    
                    const barHeight = (val / 255) * 50;
                    const rad = (i * 2 * Math.PI) / bars;
                    
                    const x1 = centerX + Math.cos(rad) * radius;
                    const y1 = centerY + Math.sin(rad) * radius;
                    const x2 = centerX + Math.cos(rad) * (radius + barHeight);
                    const y2 = centerY + Math.sin(rad) * (radius + barHeight);

                    ctx.strokeStyle = `rgba(255, 255, 255, ${val/300 + 0.1})`;
                    ctx.lineWidth = 4;
                    ctx.beginPath();
                    ctx.moveTo(x1, y1);
                    ctx.lineTo(x2, y2);
                    ctx.stroke();
                }
            }
        };

        draw();

        return () => cancelAnimationFrame(animationRef.current);
    }, [analyser, mode, isPlaying]);

    return (
        <canvas 
            ref={canvasRef} 
            width={width} 
            height={height} 
            className={className} 
        />
    );
};
