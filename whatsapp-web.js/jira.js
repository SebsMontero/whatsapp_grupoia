const axios = require('axios');
require('dotenv').config();
const FormData = require('form-data');
const sharp = require('sharp');

// Configuración de Jira
const JIRA_EMAIL = process.env.JIRA_EMAIL; // Correo de Jira
const JIRA_API_KEY = process.env.JIRA_API_KEY; // API Key
const JIRA_BASE_URL = process.env.JIRA_BASE_URL; // URL de Jira
const JIRA_PROJECT_KEY = process.env.JIRA_PROJECT_KEY; // Clave del proyecto en Jira

// Función original mantenida
async function createJiraTicket(summary, description, projectKey, issueType = 'Task') {
    const url = `${JIRA_BASE_URL}/rest/api/3/issue`;

    const data = {
        fields: {
            project: {
                key: projectKey,
            },
            summary: summary,
            description: {
                type: 'doc',
                version: 1,
                content: [
                    {
                        type: 'paragraph',
                        content: [
                            {
                                text: description,
                                type: 'text',
                            },
                        ],
                    },
                ],
            },
            issuetype: {
                name: issueType,
            },
        },
    };

    try {
        const response = await axios.post(url, data, {
            auth: {
                username: JIRA_EMAIL,
                password: JIRA_API_KEY,
            },
            headers: {
                'Content-Type': 'application/json',
            },
        });
        return response.data.key;
    } catch (error) {
        console.error('Error al crear el ticket en Jira:', error.response ? error.response.data : error.message);
        return null;
    }
}

// Nueva función para adjuntar archivos
async function attachFileToJira(issueKey, fileData) {
    try {
        // Comprimir la imagen
        const compressedImage = await sharp(Buffer.from(fileData.data, 'base64'))
            .resize(1200) // Ancho máximo 1200px (mantiene aspect ratio)
            .jpeg({ quality: 80 }) // Convertir a JPEG con calidad 80%
            .toBuffer();

        const form = new FormData();
        form.append('file', compressedImage, {
            filename: fileData.filename.replace(/\.[^/.]+$/, '.jpg'),
            contentType: 'image/jpeg'
        });

        const response = await axios.post(
            `${JIRA_BASE_URL}/rest/api/3/issue/${issueKey}/attachments`,
            form,
            {
                auth: {
                    username: JIRA_EMAIL,
                    password: JIRA_API_KEY
                },
                headers: {
                    ...form.getHeaders(),
                    'X-Atlassian-Token': 'no-check'
                },
                maxContentLength: Infinity,
                maxBodyLength: Infinity
            }
        );

        return response.data[0].filename;
    } catch (error) {
        console.error('Error al adjuntar archivo en Jira:', error.response ? error.response.data : error.message);
        return null;
    }
}

// Exportar ambas funciones
module.exports = { 
    createJiraTicket,
    attachFileToJira
};