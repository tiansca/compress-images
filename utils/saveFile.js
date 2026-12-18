const {imagePath} = require('../config/path')
const fs = require('fs')
const path = require('path')
const JSONDB = require('./jsonDb')
const sharp = require('sharp')
const { getFormatOptions, normalizeFormat, supportsAnimation } = require('./formatOptions')
const { maxAnimatedPixels, maxFramePixels } = require('../config/limits')
const pLimit = require('p-limit');
const limit = pLimit(2); // 限制并发数
// 动图编码单独串行：多帧大图解码后占用成百 MB 内存，并发两个容易把内存打满导致任务卡住
const animatedLimit = pLimit(1);

// sharp.cache(false); // 禁用缓存，以避免内存占用过高
sharp.simd(false); // 禁用SIMD
sharp.cache({ memory: 0, files: 0 });
/*
* taskId: 任务id
* files: 文件列表
* type: 扩展名*/
const saveFile = async (taskId, files, option) => {
  try {
    // 创建任务目录
    const taskDir = path.join(__dirname, '../', `${imagePath}/${taskId}`)
    if (!fs.existsSync(taskDir)) {
      fs.mkdirSync(taskDir, { recursive: true })
    }

    // 初始化任务状态
    const fileEntries = files.map((file, index) => ({
      name: file.originalFilename,
      status: 'waiting',
      size: file.size
    }))
    await JSONDB.setTask(taskId, fileEntries)

    // 3. 使用 p-limit 包装所有任务
    const tasks = files.map((file, index) =>
      limit(async () => { // 将每个任务包装到limit中
        const { filepath, originalFilename, size } = file
        const targetPath = path.join(taskDir, originalFilename)

        try {
          await compressImage(
            filepath,
            targetPath,
            option,
            originalFilename,
            taskId,
            index,
            size
          )
        } catch (err) {
          console.error(`文件 ${originalFilename} 处理失败:`, err)
          JSONDB.setTaskStatus(taskId, {
            name: originalFilename,
            status: 'error',
            error: err.message
          }, index)
          throw err // 抛出错误以触发整体Promise.all的catch
        }
      })
    )

    // 4. 等待所有任务完成
    await Promise.all(tasks)

  } catch (err) {
    console.error('任务处理失败:', err)
    throw new Error(`文件处理失败: ${err.message}`)
  } finally {
    files = null // 帮助垃圾回收
    // 内存释放
    global.gc();
  }
}
const compressImage = async (inputImagePath, targetImagePath, option, fileName, taskId, index, size) => {
  let sharpObj;
  try {
    // 参数解析及初始化
    let format = normalizeFormat(option.format?.[0] || path.extname(targetImagePath).toLowerCase())

    // 动图只有在输出 GIF/WebP 时才按动画读取，输出 PNG/JPG 等仍取首帧
    // 必须带 animated 读元数据，否则部分 GIF 的 pageHeight 拿不到、帧高会算错
    const sourceMeta = await sharp(inputImagePath, { animated: true, limitInputPixels: false })
      .metadata()
      .catch(() => ({}))
    const frameCount = sourceMeta.pages || 1
    const keepAnimation = supportsAnimation(format) && frameCount > 1
    if (keepAnimation) {
      // sharp 默认限制 2.68 亿像素，多帧动图很容易超，这里自行按总像素把关
      const frameWidth = sourceMeta.width || 0
      const frameHeight = sourceMeta.pageHeight || Math.round((sourceMeta.height || 0) / frameCount)
      const totalPixels = frameWidth * frameHeight * frameCount
      if (frameWidth * frameHeight > maxFramePixels) {
        throw new Error(`动图单帧过大：${frameWidth}×${frameHeight}，超过单帧上限 ${(maxFramePixels / 1e6).toFixed(0)} 百万像素`)
      }
      if (totalPixels > maxAnimatedPixels) {
        throw new Error(`动图过大：${frameCount} 帧 × ${frameWidth}×${frameHeight}，合计约 ${(totalPixels / 1e6).toFixed(0)} 百万像素，超过单文件上限 ${(maxAnimatedPixels / 1e6).toFixed(0)} 百万像素`)
      }
      console.log(`动图处理：${fileName}，${frameCount} 帧 × ${frameWidth}×${frameHeight}，合计约 ${(totalPixels / 1e6).toFixed(0)} 百万像素`)
    }
    sharpObj = keepAnimation
      ? sharp(inputImagePath, { animated: true, limitInputPixels: false, sequentialRead: true })
      : sharp(inputImagePath, { sequentialRead: true});

    // 处理旋转（libvips 不支持多帧旋转，动图会跳过）
    if (option.rotate?.[0]) {
      if (keepAnimation) {
        console.warn(`动图不支持旋转，已跳过：${fileName}`)
      } else {
        sharpObj = sharpObj.rotate(Number(option.rotate[0]));
      }
    }

    // 处理尺寸调整
    const width = option.width?.[0] ? Number(option.width[0]) : null;
    const height = option.height?.[0] ? Number(option.height[0]) : null;
    if (width || height) {
      var sizeOption = {}
      if (width) {
        sizeOption.width = width;
      }
      if (height) {
        sizeOption.height = height;
      }
      sharpObj = sharpObj.resize(sizeOption);
    }

    // 设置输出格式及选项（统一入口，见 utils/formatOptions.js）
    const formatOptions = getFormatOptions(format, option);
    sharpObj = sharpObj.toFormat(format, formatOptions);

    // 生成输出路径并处理元数据
    targetImagePath = targetImagePath.replace(/\.[^.]+$/, `.${format}`);
    const writeFile = () => sharpObj.withMetadata(false).toFile(targetImagePath);
    // 动图串行编码，避免多个大动图同时解码
    await (keepAnimation ? animatedLimit(writeFile) : writeFile());

    // 更新任务状态
    const fileSize = (await fs.promises.stat(targetImagePath)).size;
    await JSONDB.setTaskStatus(taskId, {
      name: fileName,
      status: 'success',
      size: size,
      compressedSize: fileSize,
      url: targetImagePath.split('public')[1] + '?' + Date.now()
    }, index);
  } catch (err) {
    console.error('压缩失败:', err);
    JSONDB.setTaskStatus(taskId, {
      name: fileName,
      status: 'error',
      error: err.message
    }, index);
    throw err; // 抛出错误以便外层捕获
  } finally {
    if (sharpObj) {
      sharpObj.destroy();
      sharpObj = null;
    }
    global.gc();
  }
}
module.exports = saveFile
