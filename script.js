/**
 * ARQ Protocol Simulator - Go-Back-N & Selective Repeat
 * Event-driven simulation with visual rendering
 */

// ============================================================
// CONFIGURATION & CONSTANTS
// ============================================================

const CONFIG = {
    FRAME_WIDTH: 60,
    FRAME_HEIGHT: 40,
    CANVAS_PADDING: 50,
    SENDER_Y: 100,
    RECEIVER_Y: 400,
    ANIMATION_SPEED: 200, // pixels per second
    ACK_SPEED: 150, // pixels per second
    FRAME_VERTICAL_SPACING: 80,
};

// ============================================================
// SIMULATION ENGINE
// ============================================================

class ARQSimulator {
    constructor() {
        // Protocol state
        this.protocol = 'gbn'; // 'gbn' or 'sr'
        this.totalFrames = 8;
        this.windowSize = 4;
        this.timeoutDuration = 3000; // milliseconds
        this.lossProb = 0; // 0 to 1
        this.speedMultiplier = 1;
        this.lastAckArrived = false;
        
        // Sender state
        this.senderBase = 0;
        this.senderNextSeq = 0;
        
        // Receiver state
        this.receiverNextExpected = 0;
        
        // Frame tracking
        this.frames = [];
        this.initializeFrames();
        
        // Timers
        this.timers = new Map(); // frame number -> timeout handle
        this.gbnTimer = null; // Single timer for GBN
        
        // Animation state
        this.inTransit = []; // Frames moving from sender to receiver
        this.acksInTransit = []; // ACKs moving from receiver to sender
        this.currentTime = 0;
        this.simulating = false;
        this.eventLog = [];
        
        // Event queue for step-by-step execution
        this.eventQueue = [];
        this.lastEventTime = 0;
    }
    
    initializeFrames() {
        this.frames = [];
        for (let i = 0; i < this.totalFrames; i++) {
            this.frames.push({
                seqNum: i,
                sent: false,
                sentTime: null,
                acknowledged: false,
                ackTime: null,
                lost: false,
                retransmitted: false,
                retransmitCount: 0,
            });
        }
    }
    
    reset() {
        this.senderBase = 0;
        this.senderNextSeq = 0;
        this.receiverNextExpected = 0;
        this.currentTime = 0;
        this.simulating = false;
        this.eventQueue = [];
        this.lastEventTime = 0;
        this.lastAckArrived = false;
        
        // Clear all timers
        this.clearAllTimers();
        
        // Reset frames
        this.initializeFrames();
        
        // Clear animations
        this.inTransit = [];
        this.acksInTransit = [];
        
        // Clear log
        this.eventLog = [];
        
        this.addLog('Simulation reset', 'info');
    }
    
    clearAllTimers() {
        this.timers.forEach(handle => clearTimeout(handle));
        this.timers.clear();
        if (this.gbnTimer) {
            clearTimeout(this.gbnTimer);
            this.gbnTimer = null;
        }
    }
    
    /**
     * Schedule next simulation event
     * Returns true if there are more events to process
     */
    executeNextEvent() {
        // Check for timeouts
        this.checkTimeouts();
        
        // Send frames if window allows
        if (this.senderNextSeq < this.totalFrames &&
            this.senderNextSeq < this.senderBase + this.windowSize) {
            this.sendFrame(this.senderNextSeq);
            this.senderNextSeq++;
            return true;
        }
        
        // Check if all frames are acknowledged
        if (this.isComplete()) {
            this.addLog('All frames successfully transmitted and acknowledged!', 'success');
            return false;
        }
        
        return false;
    }
    
    sendFrame(seqNum) {
        const frame = this.frames[seqNum];
        if (!frame) return;
        
        frame.sent = true;
        frame.sentTime = this.currentTime;
        
        const lost = Math.random() < this.lossProb;
        frame.lost = lost;
        
        if (lost) {
            this.addLog(`Frame ${seqNum} LOST`, 'error');
        } else {
            this.addLog(`Frame ${seqNum} sent`, 'info');
        }
        
        // Add to transit (won't reach receiver if lost)
        if (!lost) {
            this.inTransit.push({
                seqNum: seqNum,
                startX: CONFIG.CANVAS_PADDING + CONFIG.FRAME_WIDTH,
                endX: this.getCanvasWidth() - CONFIG.CANVAS_PADDING - CONFIG.FRAME_WIDTH,
                y: CONFIG.SENDER_Y,
                targetY: CONFIG.RECEIVER_Y,
                progress: 0,
                departTime: this.currentTime,
            });
        }
    }
    
    checkTimeouts() {
        if (this.protocol === 'gbn') {
            this.checkGBNTimeout();
        } else if (this.protocol === 'sr') {
            this.checkSRTimeout();
        }
    }
    
    checkGBNTimeout() {
        // GBN has single timer for oldest unacked frame
        if (this.senderBase < this.senderNextSeq) {
            const oldestFrame = this.frames[this.senderBase];
            if (oldestFrame && oldestFrame.sent && !oldestFrame.acknowledged) {
                if (this.currentTime - oldestFrame.sentTime > this.timeoutDuration) {
                    this.addLog(`Timeout for frame ${this.senderBase}. Retransmitting from frame ${this.senderBase}`, 'warning');
                    
                    // Retransmit all frames from base
                    for (let i = this.senderBase; i < this.senderNextSeq; i++) {
                        const frame = this.frames[i];
                        if (!frame.acknowledged) {
                            frame.retransmitted = true;
                            frame.retransmitCount++;
                            frame.sentTime = this.currentTime;
                            
                            const lost = Math.random() < this.lossProb;
                            frame.lost = lost;
                            
                            if (!lost) {
                                this.inTransit.push({
                                    seqNum: i,
                                    startX: CONFIG.CANVAS_PADDING + CONFIG.FRAME_WIDTH,
                                    endX: this.getCanvasWidth() - CONFIG.CANVAS_PADDING - CONFIG.FRAME_WIDTH,
                                    y: CONFIG.SENDER_Y,
                                    targetY: CONFIG.RECEIVER_Y,
                                    progress: 0,
                                    departTime: this.currentTime,
                                });
                            }
                        }
                    }
                }
            }
        }
    }
    
    checkSRTimeout() {
        // SR has per-frame timers
        for (let i = this.senderBase; i < this.senderNextSeq; i++) {
            const frame = this.frames[i];
            if (frame && frame.sent && !frame.acknowledged) {
                if (this.currentTime - frame.sentTime > this.timeoutDuration) {
                    this.addLog(`Timeout for frame ${i}. Retransmitting`, 'warning');
                    
                    frame.retransmitted = true;
                    frame.retransmitCount++;
                    frame.sentTime = this.currentTime;
                    
                    const lost = Math.random() < this.lossProb;
                    frame.lost = lost;
                    
                    if (!lost) {
                        this.inTransit.push({
                            seqNum: i,
                            startX: CONFIG.CANVAS_PADDING + CONFIG.FRAME_WIDTH,
                            endX: this.getCanvasWidth() - CONFIG.CANVAS_PADDING - CONFIG.FRAME_WIDTH,
                            y: CONFIG.SENDER_Y,
                            targetY: CONFIG.RECEIVER_Y,
                            progress: 0,
                            departTime: this.currentTime,
                        });
                    }
                }
            }
        }
    }
    
    /**
     * Process frame arrival at receiver
     */
    processFrameArrival(seqNum) {
        const frame = this.frames[seqNum];
        
        if (this.protocol === 'gbn') {
            // GBN: Only accept in-order frames
            if (seqNum === this.receiverNextExpected) {
                this.addLog(`Frame ${seqNum} received in-order`, 'success');
                frame.ackTime = this.currentTime;
                
                // Generate cumulative ACK
                this.receiverNextExpected++;
                
                // Update base if it matches
                if (seqNum === this.senderBase) {
                    this.advanceGBNWindow();
                }
                
                // Send ACK for next expected
                this.generateACK(this.receiverNextExpected - 1);
            } else {
                this.addLog(`Frame ${seqNum} out-of-order. Expecting ${this.receiverNextExpected}. Discarded.`, 'error');
            }
        } else if (this.protocol === 'sr') {
            // SR: Accept out-of-order, buffer them
            if (seqNum >= this.receiverNextExpected &&
                seqNum < this.receiverNextExpected + this.windowSize) {
                
                this.addLog(`Frame ${seqNum} received (in window)`, 'success');
                frame.ackTime = this.currentTime;
                
                // Send individual ACK
                this.generateACK(seqNum);
                
                // Check if we can advance window
                this.advanceSRWindow();
            } else {
                this.addLog(`Frame ${seqNum} outside receiver window. Discarded.`, 'error');
            }
        }
    }
    
    generateACK(ackNum) {
        this.addLog(`ACK ${ackNum} generated`, 'success');
        
        // Add to transit
        this.acksInTransit.push({
            ackNum: ackNum,
            startX: this.getCanvasWidth() - CONFIG.CANVAS_PADDING - CONFIG.FRAME_WIDTH,
            endX: CONFIG.CANVAS_PADDING + CONFIG.FRAME_WIDTH,
            y: CONFIG.RECEIVER_Y,
            targetY: CONFIG.SENDER_Y,
            progress: 0,
            departTime: this.currentTime,
        });
    }
    
    /**
     * Process ACK arrival at sender
     */
    processACKArrival(ackNum) {
        this.addLog(`ACK ${ackNum} received`, 'success');
        this.lastAckArrived = true;
        
        if (this.protocol === 'gbn') {
            // Mark all frames up to and including ackNum as acknowledged
            for (let i = this.senderBase; i <= ackNum; i++) {
                if (this.frames[i]) {
                    this.frames[i].acknowledged = true;
                }
            }
            // Advance base
            this.senderBase = Math.max(this.senderBase, ackNum + 1);
        } else if (this.protocol === 'sr') {
            // Mark specific frame as acknowledged
            if (this.frames[ackNum]) {
                this.frames[ackNum].acknowledged = true;
            }
            
            // Try to advance base
            while (this.senderBase < this.totalFrames &&
                   this.frames[this.senderBase].acknowledged) {
                this.senderBase++;
            }
        }
    }
    
    advanceGBNWindow() {
        // Base was already advanced in processACKArrival
    }
    
    advanceSRWindow() {
        // Move base forward if consecutive frames are acked
        while (this.senderBase < this.totalFrames &&
               this.frames[this.senderBase].acknowledged) {
            this.senderBase++;
        }
    }
    
    isComplete() {
        return this.senderBase >= this.totalFrames &&
               this.senderNextSeq >= this.totalFrames;
    }
    
    addLog(message, type = 'info') {
        const timestamp = (this.currentTime / 1000).toFixed(2);
        this.eventLog.push({ message, type, time: timestamp });
        
        // Keep only last 50 entries
        if (this.eventLog.length > 50) {
            this.eventLog.shift();
        }
    }
    
    getCanvasWidth() {
        const canvas = document.getElementById('simulationCanvas');
        return canvas ? canvas.width : 800;
    }
    
    updateState() {
        const frameSpeed = CONFIG.ANIMATION_SPEED * this.speedMultiplier;
        const ackSpeed = CONFIG.ACK_SPEED * this.speedMultiplier;

        // Move frames in transit
        for (let i = this.inTransit.length - 1; i >= 0; i--) {
            const transit = this.inTransit[i];
            transit.progress += frameSpeed * 0.016; // Assume 60 FPS
            transit.y += (transit.targetY - transit.y) * 0.05;
            
            const totalDistance = transit.endX - transit.startX;
            const distanceTraveled = transit.progress;
            
            if (distanceTraveled >= totalDistance) {
                // Frame arrived at receiver
                this.processFrameArrival(transit.seqNum);
                this.inTransit.splice(i, 1);
            } else {
                transit.x = transit.startX + distanceTraveled;
            }
        }
        
        // Move ACKs in transit
        for (let i = this.acksInTransit.length - 1; i >= 0; i--) {
            const ack = this.acksInTransit[i];
            ack.progress += ackSpeed * 0.016;
            ack.y += (ack.targetY - ack.y) * 0.05;
            
            const totalDistance = Math.abs(ack.endX - ack.startX);
            const distanceTraveled = ack.progress;
            
            if (distanceTraveled >= totalDistance) {
                // ACK arrived at sender
                this.processACKArrival(ack.ackNum);
                this.acksInTransit.splice(i, 1);
            } else {
                ack.x = ack.startX - distanceTraveled;
            }
        }
    }
}

// ============================================================
// UI CONTROLLER
// ============================================================

class UIController {
    constructor(simulator) {
        this.simulator = simulator;
        this.animationFrameId = null;
        this.playing = false;
        this.slowMode = true;
        this.simulator.speedMultiplier = 0.5;
        
        this.setupEventListeners();
        this.updateDisplay();
    }
    
    setupEventListeners() {
        document.getElementById('playBtn').addEventListener('click', () => this.play());
        document.getElementById('pauseBtn').addEventListener('click', () => this.pause());
        document.getElementById('stepBtn').addEventListener('click', () => this.step());
        document.getElementById('resetBtn').addEventListener('click', () => this.reset());
        document.getElementById('slowMode').addEventListener('change', (e) => {
            this.slowMode = e.target.checked;
            this.simulator.speedMultiplier = this.slowMode ? 0.5 : 1;
        });
        
        document.getElementById('totalFrames').addEventListener('change', (e) => {
            this.simulator.totalFrames = parseInt(e.target.value);
            this.simulator.initializeFrames();
            this.simulator.senderNextSeq = 0;
            this.updateDisplay();
        });
        
        document.getElementById('windowSize').addEventListener('change', (e) => {
            this.simulator.windowSize = parseInt(e.target.value);
            this.updateDisplay();
        });
        
        document.getElementById('timeout').addEventListener('change', (e) => {
            this.simulator.timeoutDuration = parseFloat(e.target.value) * 1000;
        });
        
        document.getElementById('lossProb').addEventListener('change', (e) => {
            this.simulator.lossProb = parseInt(e.target.value) / 100;
            document.getElementById('lossProbValue').textContent = e.target.value + '%';
        });
        
        document.getElementById('protocol').addEventListener('change', (e) => {
            this.simulator.protocol = e.target.value;
            this.simulator.reset();
            this.updateDisplay();
        });
    }
    
    play() {
        if (!this.playing) {
            this.playing = true;
            this.simulator.speedMultiplier = this.slowMode ? 0.5 : 1;
            this.simulationLoop();
        }
    }
    
    pause() {
        this.playing = false;
        if (this.animationFrameId) {
            cancelAnimationFrame(this.animationFrameId);
        }
    }
    
    step() {
        this.pause();
        const hasMore = this.simulator.executeNextEvent();
        this.simulator.currentTime += 100 * (this.slowMode ? 0.5 : 1);
        this.simulator.updateState();
        this.updateDisplay();
        renderer.render();
    }
    
    reset() {
        this.pause();
        this.simulator.reset();
        this.simulator.speedMultiplier = this.slowMode ? 0.5 : 1;
        this.updateDisplay();
        renderer.render();
    }
    
    simulationLoop = () => {
        if (this.playing) {
            // Execute one event per frame
            if (!this.simulator.isComplete()) {
                this.simulator.executeNextEvent();
                this.simulator.currentTime += 16 * (this.slowMode ? 0.5 : 1); // ~60 FPS
                this.simulator.updateState();
                this.updateDisplay();
                renderer.render();
                if (this.slowMode && this.simulator.lastAckArrived) {
                    this.simulator.lastAckArrived = false;
                    this.pause();
                    return;
                }
                this.animationFrameId = requestAnimationFrame(this.simulationLoop);
            } else {
                this.playing = false;
            }
        }
    };
    
    updateDisplay() {
        // Update state variables
        document.getElementById('baseValue').textContent = this.simulator.senderBase;
        document.getElementById('nextSeqValue').textContent = this.simulator.senderNextSeq;
        document.getElementById('windowSizeValue').textContent = this.simulator.windowSize;
        document.getElementById('statusValue').textContent =
            this.simulator.isComplete() ? 'Complete' :
            this.playing ? 'Running' : 'Paused';
        
        // Update sender window display
        this.updateWindowDisplay('senderWindow', this.simulator.senderBase,
            Math.min(this.simulator.senderBase + this.simulator.windowSize,
                this.simulator.totalFrames));
        
        // Update receiver window display (for SR)
        if (this.simulator.protocol === 'sr') {
            this.updateWindowDisplay('receiverWindow', this.simulator.receiverNextExpected,
                Math.min(this.simulator.receiverNextExpected + this.simulator.windowSize,
                    this.simulator.totalFrames));
        } else {
            document.getElementById('receiverWindow').innerHTML = '-';
        }
        
        // Update status log
        this.updateStatusLog();
    }
    
    updateWindowDisplay(elementId, start, end) {
        const container = document.getElementById(elementId);
        container.innerHTML = '';
        
        for (let i = 0; i < this.simulator.totalFrames; i++) {
            const frame = this.simulator.frames[i];
            const frameEl = document.createElement('div');
            frameEl.className = 'frame-box';
            frameEl.textContent = i;
            
            if (i >= start && i < end) {
                frameEl.classList.add('in-window');
            }
            
            if (frame.acknowledged) {
                frameEl.classList.add('acknowledged');
            }
            
            if (frame.lost) {
                frameEl.classList.add('lost');
            }
            
            container.appendChild(frameEl);
        }
    }
    
    updateStatusLog() {
        const logContainer = document.getElementById('statusLog');
        logContainer.innerHTML = '';
        
        this.simulator.eventLog.forEach(entry => {
            const logEntry = document.createElement('div');
            logEntry.className = `log-entry ${entry.type}`;
            logEntry.textContent = `[${entry.time}s] ${entry.message}`;
            logContainer.appendChild(logEntry);
        });
        
        logContainer.scrollTop = logContainer.scrollHeight;
    }
}

// ============================================================
// RENDERER
// ============================================================

class Renderer {
    constructor(simulator) {
        this.simulator = simulator;
        this.canvas = document.getElementById('simulationCanvas');
        this.ctx = this.canvas.getContext('2d');
        
        this.setupCanvas();
    }
    
    setupCanvas() {
        const rect = this.canvas.parentElement.getBoundingClientRect();
        this.canvas.width = rect.width - 4;
        this.canvas.height = rect.height - 4;
    }
    
    render() {
        this.clearCanvas();
        this.drawBackground();
        this.drawLabels();
        this.drawSenderFrames();
        this.drawReceiverFrames();
        this.drawWindows();
        this.drawFramesInTransit();
        this.drawACKsInTransit();
        this.drawTimeline();
    }
    
    clearCanvas() {
        this.ctx.fillStyle = '#111522';
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }
    
    drawBackground() {
        // Grid
        this.ctx.strokeStyle = 'rgba(90, 120, 160, 0.06)';
        this.ctx.lineWidth = 1;
        
        for (let x = 0; x < this.canvas.width; x += 50) {
            this.ctx.beginPath();
            this.ctx.moveTo(x, 0);
            this.ctx.lineTo(x, this.canvas.height);
            this.ctx.stroke();
        }
        
        for (let y = 0; y < this.canvas.height; y += 50) {
            this.ctx.beginPath();
            this.ctx.moveTo(0, y);
            this.ctx.lineTo(this.canvas.width, y);
            this.ctx.stroke();
        }
    }
    
    drawLabels() {
        this.ctx.fillStyle = '#7fb6c8';
        this.ctx.font = 'bold 14px Arial';
        this.ctx.fillText('SENDER', CONFIG.CANVAS_PADDING, CONFIG.SENDER_Y - 30);
        this.ctx.fillText('RECEIVER', CONFIG.CANVAS_PADDING, CONFIG.RECEIVER_Y - 30);
    }
    
    drawSenderFrames() {
        for (let i = 0; i < this.simulator.totalFrames; i++) {
            const x = CONFIG.CANVAS_PADDING + CONFIG.FRAME_WIDTH + i * (CONFIG.FRAME_WIDTH + 10);
            const frame = this.simulator.frames[i];
            
            this.drawFrameBox(x, CONFIG.SENDER_Y, i, frame);
        }
    }
    
    drawReceiverFrames() {
        for (let i = 0; i < this.simulator.totalFrames; i++) {
            const x = CONFIG.CANVAS_PADDING + CONFIG.FRAME_WIDTH + i * (CONFIG.FRAME_WIDTH + 10);
            const frame = this.simulator.frames[i];
            
            this.drawFrameBox(x, CONFIG.RECEIVER_Y, i, frame, true);
        }
    }
    
    drawFrameBox(x, y, seqNum, frame, isReceiver = false) {
        // Determine color
        let fillColor = 'rgba(30, 34, 49, 0.9)';
        let strokeColor = '#2d3343';
        let textColor = '#a7b0bf';
        
        if (frame.acknowledged) {
            fillColor = 'rgba(116, 201, 154, 0.2)';
            strokeColor = '#74c99a';
            textColor = '#74c99a';
        } else if (frame.sent && !isReceiver) {
            fillColor = 'rgba(127, 182, 200, 0.2)';
            strokeColor = '#7fb6c8';
            textColor = '#7fb6c8';
        }
        
        if (frame.lost) {
            fillColor = 'rgba(217, 129, 126, 0.2)';
            strokeColor = '#d9817e';
            textColor = '#d9817e';
        }
        
        // Draw box
        this.ctx.fillStyle = fillColor;
        this.ctx.strokeStyle = strokeColor;
        this.ctx.lineWidth = 2;
        this.ctx.fillRect(x, y, CONFIG.FRAME_WIDTH, CONFIG.FRAME_HEIGHT);
        this.ctx.strokeRect(x, y, CONFIG.FRAME_WIDTH, CONFIG.FRAME_HEIGHT);
        
        // Draw number
        this.ctx.fillStyle = textColor;
        this.ctx.font = 'bold 12px monospace';
        this.ctx.textAlign = 'center';
        this.ctx.textBaseline = 'middle';
        this.ctx.fillText(seqNum, x + CONFIG.FRAME_WIDTH / 2, y + CONFIG.FRAME_HEIGHT / 2);
        
        // Draw retransmission indicator
        if (frame.retransmitted) {
            this.ctx.fillStyle = '#d9b26d';
            this.ctx.font = '10px Arial';
            this.ctx.fillText('R', x + CONFIG.FRAME_WIDTH - 5, y + 5);
        }
    }
    
    drawWindows() {
        // Sender window
        const senderWindowStart = CONFIG.CANVAS_PADDING + CONFIG.FRAME_WIDTH +
                                  this.simulator.senderBase * (CONFIG.FRAME_WIDTH + 10);
        const senderWindowEnd = senderWindowStart +
                               this.simulator.windowSize * (CONFIG.FRAME_WIDTH + 10);
        
        this.ctx.strokeStyle = 'rgba(127, 182, 200, 0.5)';
        this.ctx.lineWidth = 3;
        this.ctx.setLineDash([5, 5]);
        this.ctx.strokeRect(senderWindowStart - 5, CONFIG.SENDER_Y - 5,
                           senderWindowEnd - senderWindowStart + 10, CONFIG.FRAME_HEIGHT + 10);
        this.ctx.setLineDash([]);
        
        // Receiver window (SR only)
        if (this.simulator.protocol === 'sr') {
            const receiverWindowStart = CONFIG.CANVAS_PADDING + CONFIG.FRAME_WIDTH +
                                       this.simulator.receiverNextExpected * (CONFIG.FRAME_WIDTH + 10);
            const receiverWindowEnd = receiverWindowStart +
                                     this.simulator.windowSize * (CONFIG.FRAME_WIDTH + 10);
            
            this.ctx.strokeStyle = 'rgba(159, 183, 160, 0.5)';
            this.ctx.lineWidth = 3;
            this.ctx.setLineDash([5, 5]);
            this.ctx.strokeRect(receiverWindowStart - 5, CONFIG.RECEIVER_Y - 5,
                               receiverWindowEnd - receiverWindowStart + 10, CONFIG.FRAME_HEIGHT + 10);
            this.ctx.setLineDash([]);
        }
    }
    
    drawFramesInTransit() {
        for (const transit of this.simulator.inTransit) {
            this.drawMovingFrame(transit.x, transit.y, transit.seqNum);
        }
    }
    
    drawACKsInTransit() {
        for (const ack of this.simulator.acksInTransit) {
            this.drawMovingACK(ack.x, ack.y, ack.ackNum);
        }
    }
    
    drawMovingFrame(x, y, seqNum) {
        this.ctx.fillStyle = 'rgba(127, 182, 200, 0.8)';
        this.ctx.strokeStyle = '#7fb6c8';
        this.ctx.lineWidth = 2;
        this.ctx.fillRect(x - CONFIG.FRAME_WIDTH / 2, y - CONFIG.FRAME_HEIGHT / 2,
                         CONFIG.FRAME_WIDTH, CONFIG.FRAME_HEIGHT);
        this.ctx.strokeRect(x - CONFIG.FRAME_WIDTH / 2, y - CONFIG.FRAME_HEIGHT / 2,
                           CONFIG.FRAME_WIDTH, CONFIG.FRAME_HEIGHT);
        
        this.ctx.fillStyle = '#ffffff';
        this.ctx.font = 'bold 12px monospace';
        this.ctx.textAlign = 'center';
        this.ctx.textBaseline = 'middle';
        this.ctx.fillText(seqNum, x, y);
    }
    
    drawMovingACK(x, y, ackNum) {
        // Draw ACK as smaller circle with number
        this.ctx.fillStyle = 'rgba(116, 201, 154, 0.8)';
        this.ctx.strokeStyle = '#74c99a';
        this.ctx.lineWidth = 2;
        
        this.ctx.beginPath();
        this.ctx.arc(x, y, 15, 0, Math.PI * 2);
        this.ctx.fill();
        this.ctx.stroke();
        
        this.ctx.fillStyle = '#000000';
        this.ctx.font = 'bold 10px monospace';
        this.ctx.textAlign = 'center';
        this.ctx.textBaseline = 'middle';
        this.ctx.fillText('A' + ackNum, x, y);
    }
    
    drawTimeline() {
        const timeStr = (this.simulator.currentTime / 1000).toFixed(2) + 's';
        this.ctx.fillStyle = '#7fb6c8';
        this.ctx.font = 'bold 12px Arial';
        this.ctx.textAlign = 'right';
        this.ctx.fillText(timeStr, this.canvas.width - 20, 30);
    }
}

// ============================================================
// INITIALIZATION
// ============================================================

let simulator;
let uiController;
let renderer;

window.addEventListener('load', () => {
    simulator = new ARQSimulator();
    uiController = new UIController(simulator);
    renderer = new Renderer(simulator);
    renderer.render();
    
    // Update canvas on window resize
    window.addEventListener('resize', () => {
        renderer.setupCanvas();
        renderer.render();
    });
});
