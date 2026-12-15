const {imagePath} = require('../config/path')
const fs = require('fs')
const path = require('path')
const JSONDB = require('./jsonDb')
const sharp = require('sharp')
const { getFormatOptions, normalizeFormat } = require('./formatOptions')
/*
* taskId: 任务id
* files: 文件列表
* type: 扩展名*/
const saveFileSingle = (taskId, file, option) => {
  return new Promise(async (resolve, reject) => {
    // 创建taskId目录
    if (!fs.existsSync(path.join(__dirname, '../', `${imagePath}/${taskId}`))) {
      fs.mkdirSync(path.join(__dirname, '../', `${imagePath}/${taskId}`))
    }
    JSONDB.setTask(taskId, [{
      name: file.originalFilename,
      status: 'waiting',
      size: file.size
    }])
    const {filepath, originalFilename} = file
    // 获取扩展名
    const fileName = `${originalFilename}`
    const targetPath = path.join(__dirname, '../', `${imagePath}/${taskId}`, fileName)
    // console.log(targetPath, 'targetPath')
    const res = await compressImage(filepath, targetPath, option, fileName, taskId, 0, file.size)
    resolve(res)
  })
}
const compressImage = async (inputImagePath, targetImagePath, option, fileName, taskId, index, size) => {
  return new Promise(async (resolve, reject) => {
    let format = normalizeFormat(option.format?.[0] || path.extname(targetImagePath))
    if (!format) format = 'png'

    let sharpObj = format === 'gif'
      ? sharp(inputImagePath, { animated: true })
      : sharp(inputImagePath)

    // 旋转
    if (Number(option.rotate?.[0])) {
      sharpObj = sharpObj.rotate(Number(option.rotate[0]))
    }

    // 大小，如果有宽度并且没有高度
    const width = option.width?.[0] ? Number(option.width[0]) : null
    const height = option.height?.[0] ? Number(option.height[0]) : null
    if (width && !height) {
      sharpObj = sharpObj.resize({width})
    } else if (height && !width) {
      sharpObj = sharpObj.resize({height})
    } else if (width && height) {
      sharpObj = sharpObj.resize({width, height})
    }

    // 输出格式参数统一入口（见 utils/formatOptions.js）
    sharpObj = sharpObj.toFormat(format, getFormatOptions(format, option))

    // 更改扩展名
    targetImagePath = targetImagePath.replace(/\.[^.]+$/, `.${format}`)
    sharpObj
      .withMetadata(false)
      .toFile(targetImagePath, async (err, info) => {
        if (err) {
          console.error('Error compressing image:', err);
          sharpObj = null
          reject(err)
        } else {
          console.log('Image compressed successfully:', info);
          // 获取压缩后的文件大小
          try {
            const fileSize = await fs.promises.stat(targetImagePath)
            const saveInfo = {
              name: fileName,
              status: 'success',
              size: size,
              compressedSize: fileSize.size,
              url: targetImagePath.split('public')[1] + '?' + Date.now() // 防止缓存
            }
            await JSONDB.setTaskStatus(taskId, [saveInfo], index)
            resolve(saveInfo)
          } catch (e) {
            console.error(e)
            reject(e)
          }
          sharpObj = null
        }
      });
  })
}
module.exports = saveFileSingle
