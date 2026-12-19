# Door people counting with ML: plan and notes

Written 2026-12-18. The Time-of-Flight (ToF) sensors are not installed yet, so
everything here is a plan, not a result.

## TL;DR

- Goal: at each door, tell **direction** (in or out) and **how many people** (1 or 2),
  even when two people walk very close together, hold hands, or hug and look like one
  object to the sensor.
- The sensor is the **VL53L5CX** (8x8 depth grid, per the repo's `docs/mqtt.md`).
- ST's ML tool (most likely **NanoEdge AI Studio**) only generates code for **Arm
  Cortex-M** chips. The ESP32 is not one, so that tool is out.
- Plan: **train on a PC, run on the ESP32.** Record labelled frames, train a small model
  in Python (Keras), convert it to TensorFlow Lite, and run it on the ESP32 with
  Espressif's `esp-tflite-micro` component.
- Try a **simple rule first** (blob width, area, number of height peaks). Use ML only if
  the rule is not good enough.
- Treat hand-holding and hugging as the same outcome: **2 people**. The model needs
  "in/out x 1/2", not four separate behaviours.

## What was found (and how sure we are)

| Claim | Source | Confidence |
|---|---|---|
| NanoEdge AI Studio generates libraries for Arm Cortex-M only; not usable for ESP32 | ST community moderator reply (a forum post, not official docs) | Medium |
| ST built a people-counting model on the VL53L5CX with NanoEdge AI Studio: classes were one or two people, entering or leaving, on a NUCLEO-F411RE with an X-NUCLEO-53L5A1 board | ST case study | High |
| `esp-tflite-micro` runs TensorFlow Lite Micro on ESP32 under ESP-IDF; Espressif documents a train-on-PC, convert, embed-as-C-array workflow | Espressif component page and workshop | High |
| Edge Impulse supports the ESP32 | Not checked | Unknown |

Which ST program you were told about was not confirmed. NanoEdge AI Studio is the
assumption. The other ST AI tools I know of also target STM32 chips.

## Plan

1. **Fix the sensor mounting first.** Choose where it goes and do not move it. A move
   after recording makes the training data useless.
2. **Record labelled data.** Have the ESP32 stream raw 8x8 frames (about 15 Hz) to a PC
   over USB serial and save them with a label for each pass: empty, 1 in, 1 out,
   2 in, 2 out. Keep a hand-holding / hugging / side-by-side tag in the file name for
   later analysis, but train on the count.
3. **Vary the data.** Many different people, speeds, bags, and clothing colours (dark
   clothing can reduce ToF accuracy). Include walking in groups of three and slow
   or stopping at the door, so the model does not see them for the first time in
   production. How many passes per class are enough is not known; start with a few
   dozen per class and check the confusion matrix.
4. **Try a rule first.** On the 8x8 grid, measure blob width, total area, and how many
   height peaks appear while someone crosses. Count the errors. This is the baseline.
5. **Train a small model on the PC.** Use a short window of frames (a crossing lasts
   about a second) as input. Convert to an int8 TensorFlow Lite model, embed it in the
   firmware, run it with `esp-tflite-micro`.
6. **Test on people the model never saw.** Hold out whole people, not random frames.
   Pay most attention to "hug counted as 1 person" errors.
7. **Keep raw frames on the device.** Send only counts and events over MQTT, as
   `docs/mqtt.md` already describes.

## Fallback

Use an STM32 board for the door node, where NanoEdge AI Studio works, and send counts to
the dashboard over MQTT. This means different hardware at the door and a second
toolchain, so only do it if the ESP32 model cannot reach acceptable accuracy.
ST also sells NanoEdge libraries for non-ST Cortex-M chips under a licence for
production use; that is not relevant to the ESP32.

## Open items

- Confirm the ESP32 variant (affects speed and memory).
- Decide door sensor mounting (above the door looking down, or at the side).
- Decide what accuracy is acceptable (for example, "within 1 person per 100 entries").
- Check Edge Impulse support if a hosted training tool is wanted.
- Get approval for recording people at the doors (privacy). A depth grid is not a
  camera image, but ask anyway.

## Sources

- [ST case study: people counting with a ranging sensor](https://www.st.com/content/st_com/en/st-edge-ai-suite/case-studies/people-counting-with-a-ranging-sensor.html)
- [ST community: NanoEdge AI on non-STM32](https://community.st.com/t5/edge-ai/nanoedge-ai-on-not-stm32-microprocessors/m-p/775158/highlight/true)
- [esp-tflite-micro (Espressif component)](https://components.espressif.com/components/espressif/esp-tflite-micro)
- [Espressif workshop: TFLite Micro on ESP32](https://developer.espressif.com/workshops/esp-tflite-micro/introduction/)
