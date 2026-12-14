/**
 * 2号实验箱（传感器与执行器）真实源码跳转映射表
 */
import type { SourceJumpRequest } from '../../ftable-shared/platform.ts'

export const SENSOR_SOURCE_MAP: Record<string, SourceJumpRequest> = {
  'cc2530Sensor1:tempHumi': { moduleId: 'cc2530Sensor1', file: '01_温湿度/main.c', funcName: 'main', label: 'CC2530 SHT10 温湿度 main()' },
  'cc2530Sensor1:vibration': { moduleId: 'cc2530Sensor1', file: '02_振动/main.c', funcName: 'main', label: 'CC2530 振动传感 main()' },
  'cc2530Sensor1:airQuality': { moduleId: 'cc2530Sensor1', file: '03_空气质量/main.c', funcName: 'main', label: 'CC2530 MQ-135 空气质量 main()' },
  'cc2530Sensor1:lux': { moduleId: 'cc2530Sensor1', file: '04_光照/main.c', funcName: 'main', label: 'CC2530 TSL2581 光照 main()' },
  'cc2530Sensor1:dew': { moduleId: 'cc2530Sensor1', file: '05_雨露/main.c', funcName: 'main', label: 'CC2530 HDS10 雨露 main()' },
  'cc2530Sensor1:uart': { moduleId: 'cc2530Sensor1', file: 'common/UART.c', funcName: 'sensor_s_report', label: 'CC2530 UART.c · sensor_s_report()' },

  'cc2530Sensor2:hall': { moduleId: 'cc2530Sensor2', file: '06_霍尔/main.c', funcName: 'main', label: 'CC2530 霍尔传感 main()' },
  'cc2530Sensor2:reed': { moduleId: 'cc2530Sensor2', file: '07_干簧管/main.c', funcName: 'main', label: 'CC2530 干簧管 main()' },
  'cc2530Sensor2:irReflect': { moduleId: 'cc2530Sensor2', file: '08_红外反射/main.c', funcName: 'main', label: 'CC2530 红外反射 main()' },
  'cc2530Sensor2:pir': { moduleId: 'cc2530Sensor2', file: '09_人体监测/main.c', funcName: 'main', label: 'CC2530 人体监测 main()' },
  'cc2530Sensor2:imu': { moduleId: 'cc2530Sensor2', file: '10_九轴MPU9250/main.c', funcName: 'main', label: 'CC2530 九轴 MPU9250 main()' },

  'stm32Env:all': { moduleId: 'stm32Env', file: '综合/HardWD/UARTS1.c', funcName: 'NetDataParse', label: '环境综合 · NetDataParse()' },
  'stm32Env:tempHumi': { moduleId: 'stm32Env', file: '温湿度/User/main.c', funcName: 'main', label: 'STM32 温湿度 main()' },
  'stm32Env:pm25': { moduleId: 'stm32Env', file: 'PM2.5/User/main.c', funcName: 'main', label: 'STM32 PM2.5 采集 main()' },
  'stm32Env:uv': { moduleId: 'stm32Env', file: '紫外线/User/main.c', funcName: 'main', label: 'STM32 紫外线 main()' },

  'stm32Detect:ultrasonic': { moduleId: 'stm32Detect', file: '超声波测距/User/main.c', funcName: 'main', label: 'STM32 超声波测距 main()' },
  'stm32Detect:pir': { moduleId: 'stm32Detect', file: '热释电红外/User/main.c', funcName: 'main', label: 'STM32 热释电红外 main()' },
  'stm32Detect:irReflect': { moduleId: 'stm32Detect', file: '红外反射/User/main.c', funcName: 'main', label: 'STM32 红外反射 main()' },
  'stm32Detect:irBeam': { moduleId: 'stm32Detect', file: '红外对射/User/main.c', funcName: 'main', label: 'STM32 红外对射 main()' },

  'stm32Magnetic:hall': { moduleId: 'stm32Magnetic', file: '霍尔传感器/User/main.c', funcName: 'main', label: 'STM32 霍尔 main()' },
  'stm32Magnetic:reed': { moduleId: 'stm32Magnetic', file: '干簧管/User/main.c', funcName: 'main', label: 'STM32 干簧管 main()' },
  'stm32Magnetic:imu': { moduleId: 'stm32Magnetic', file: '九轴MPU9250/User/main.c', funcName: 'main', label: 'STM32 九轴 main()' },

  'stm32Physics:weight': { moduleId: 'stm32Physics', file: '称重传感器/User/main.c', funcName: 'main', label: 'STM32 HX712 称重 main()' },
  'stm32Physics:vibration': { moduleId: 'stm32Physics', file: '震动传感器/User/main.c', funcName: 'main', label: 'STM32 震动 main()' },

  'stm32Recognition:sound': { moduleId: 'stm32Recognition', file: '声音检测/mic.c', funcName: 'Mic_Handle_function', label: '声音检测 · Mic_Handle_function()' },
  'stm32Recognition:color': { moduleId: 'stm32Recognition', file: '颜色识别/User/main.c', funcName: 'main', label: 'TCS3200 颜色识别 main()' },
  'stm32Recognition:speech': { moduleId: 'stm32Recognition', file: '语音合成/User/handle.c', funcName: 'NetDataParse', label: 'SYN6288 语音 · NetDataParse()' },

  'stm32Switch:fan': { moduleId: 'stm32Switch', file: '风扇/HardWD/UARTS1.c', funcName: 'NetDataParse', label: '风扇控制 · UARTS1.c' },
  'stm32Switch:relay': { moduleId: 'stm32Switch', file: '继电器/RELAY.c', funcName: 'Sensor_Execute', label: '继电器 · Sensor_Execute()' },
  'stm32Switch:magnet': { moduleId: 'stm32Switch', file: '电磁铁/ds0420s.c', funcName: 'Sensor_Execute', label: '电磁铁 · Sensor_Execute()' },

  'stm32Actuator:stepper': { moduleId: 'stm32Actuator', file: '步进电机/28BYJ48.c', funcName: 'Sensor_Execute', label: '步进电机 · 28BYJ48.c' },
  'stm32Actuator:dcMotor': { moduleId: 'stm32Actuator', file: '减速电机/motor.c', funcName: 'Sensor_Execute', label: '减速电机 · Sensor_Execute()' },
  'stm32Actuator:servo': { moduleId: 'stm32Actuator', file: '舵机/HardWD/UARTS1.c', funcName: 'Sensor_Execute', label: 'PWM舵机 · Sensor_Execute()' },

  'stm32Io:alarm': { moduleId: 'stm32Io', file: '声光报警器/ALARM.C', funcName: 'Sensor_Execute', label: '声光报警 · Sensor_Execute()' },
  'stm32Io:matrixKey': { moduleId: 'stm32Io', file: '矩阵键盘/main.c', funcName: 'main', label: '4×4 矩阵键盘 main()' },
  'stm32Io:touchKey': { moduleId: 'stm32Io', file: '触控8按键/ttp229l.c', funcName: 'key_separation', label: 'TTP229L · key_separation()' },
}
