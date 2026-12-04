import {
  DriverDocumentStatus,
  DriverDocumentType,
  LivenessStatus,
  MerchantDocumentStatus,
  MerchantDocumentType,
  Prisma,
  Role,
  VerificationStatus,
} from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { z } from "zod";
import { prisma } from "../db.js";
import { ApiError } from "../errors.js";
import {
  createBallerineDocumentUrl,
  isBallerineConfigured,
  startBallerineWorkflow,
  updateBallerineWorkflowDocuments,
} from "../ballerine.js";

const applicationParams = z
  .object({ applicationId: z.string().cuid() })
  .strict();
const allowedDocumentTypes = new Set<DriverDocumentType>([
  DriverDocumentType.GOVERNMENT_ID_FRONT,
  DriverDocumentType.GOVERNMENT_ID_BACK,
  DriverDocumentType.DRIVER_LICENSE,
  DriverDocumentType.VEHICLE_REGISTRATION,
  DriverDocumentType.SELFIE,
]);
const allowedMerchantDocumentTypes = new Set<MerchantDocumentType>(
  Object.values(MerchantDocumentType)
);
const privateDocumentRoot = fileURLToPath(
  new URL("../../private-uploads/courier-documents/", import.meta.url)
);
const privateMerchantDocumentRoot = fileURLToPath(
  new URL("../../private-uploads/merchant-documents/", import.meta.url)
);
const reviewSchema = z
  .object({
    status: z.enum([
      VerificationStatus.PENDING_REVIEW,
      VerificationStatus.VERIFIED,
      VerificationStatus.REJECTED,
    ]),
    livenessStatus: z.enum(LivenessStatus).optional(),
  })
  .strict();

function documentFormat(
  buffer: Buffer,
  mimeType: string
): "jpg" | "png" | "pdf" {
  if (
    mimeType === "image/jpeg" &&
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  )
    return "jpg";
  if (
    mimeType === "image/png" &&
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return "png";
  if (
    mimeType === "application/pdf" &&
    buffer.subarray(0, 5).toString("ascii") === "%PDF-"
  )
    return "pdf";
  throw new ApiError(
    400,
    "DOCUMENT_FORMAT_NOT_SUPPORTED",
    "Upload a valid JPEG, PNG, or PDF document."
  );
}

async function sanitizeDocumentBuffer(
  buffer: Buffer,
  format: "jpg" | "png" | "pdf"
): Promise<Buffer> {
  if (format === "pdf") return buffer;
  try {
    const image = sharp(buffer, { failOn: "error" }).rotate();
    return format === "png"
      ? await image.png({ compressionLevel: 9 }).toBuffer()
      : await image.jpeg({ quality: 90 }).toBuffer();
  } catch {
    throw new ApiError(
      400,
      "DOCUMENT_NOT_AN_IMAGE",
      "Document image could not be decoded safely."
    );
  }
}

function storedDocumentFormat(objectKey: string): "jpg" | "png" | "pdf" {
  if (objectKey.endsWith(".png")) return "png";
  if (objectKey.endsWith(".pdf")) return "pdf";
  return "jpg";
}

export async function identityRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", async (request) => app.authenticate(request));

  app.post("/applications/:applicationId/documents", async (request, reply) => {
    const { applicationId } = applicationParams.parse(request.params);
    const driver = await prisma.driverProfile.findUnique({
      where: { id: applicationId },
      select: { id: true, userId: true },
    });
    if (!driver || driver.userId !== request.user.sub) {
      throw new ApiError(
        404,
        "APPLICATION_NOT_FOUND",
        "Courier application not found."
      );
    }
    let type: DriverDocumentType | undefined;
    let document: Buffer | undefined;
    let mimeType: string | undefined;
    let biometricSessionId: string | undefined;
    for await (const part of request.parts()) {
      if (part.type === "file") {
        if (part.fieldname !== "document" || document) {
          throw new ApiError(
            400,
            "INVALID_DOCUMENT_UPLOAD",
            "Provide one document file."
          );
        }
        mimeType = part.mimetype.toLowerCase();
        try {
          document = await part.toBuffer();
        } catch (error) {
          if (
            typeof error === "object" &&
            error !== null &&
            "code" in error &&
            error.code === "FST_REQ_FILE_TOO_LARGE"
          ) {
            throw new ApiError(
              413,
              "DOCUMENT_TOO_LARGE",
              "Courier documents must be 10 MB or smaller."
            );
          }
          throw error;
        }
      } else if (part.fieldname === "type" && typeof part.value === "string") {
        const parsedType = z.enum(DriverDocumentType).safeParse(part.value);
        if (!parsedType.success || !allowedDocumentTypes.has(parsedType.data)) {
          throw new ApiError(
            400,
            "INVALID_DOCUMENT_TYPE",
            "Choose a supported courier document type."
          );
        }
        type = parsedType.data;
      } else if (
        part.fieldname === "biometricSessionId" &&
        typeof part.value === "string"
      ) {
        const parsedSession = z
          .string()
          .trim()
          .min(8)
          .max(256)
          .safeParse(part.value);
        if (!parsedSession.success) {
          throw new ApiError(
            400,
            "INVALID_BIOMETRIC_SESSION",
            "Biometric session is invalid."
          );
        }
        biometricSessionId = parsedSession.data;
      } else {
        throw new ApiError(
          400,
          "INVALID_DOCUMENT_UPLOAD",
          "Upload fields are invalid."
        );
      }
    }
    if (!type || !document || !mimeType || document.length === 0) {
      throw new ApiError(
        400,
        "INVALID_DOCUMENT_UPLOAD",
        "A document type and file are required."
      );
    }
    if (type === DriverDocumentType.SELFIE && !biometricSessionId) {
      throw new ApiError(
        400,
        "BIOMETRIC_SESSION_REQUIRED",
        "A biometric verification session is required for selfie submissions."
      );
    }
    const format = documentFormat(document, mimeType);
    const sanitized = await sanitizeDocumentBuffer(document, format);
    const filename = `${randomUUID()}.${format}`;
    const directory = resolve(privateDocumentRoot, driver.id);
    const absolutePath = join(directory, filename);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await writeFile(absolutePath, sanitized, { flag: "wx", mode: 0o600 });
    let persisted = false;
    try {
      const stored = await prisma.$transaction(async (tx) => {
        const document = await tx.driverDocument.create({
          data: {
            driverProfileId: driver.id,
            type,
            objectKey: `courier-documents/${driver.id}/${filename}`,
            ...(biometricSessionId ? { biometricSessionId } : {}),
          },
          select: { id: true, type: true, status: true, submittedAt: true },
        });
        return document;
      });
      persisted = true;
      let workflowRuntimeId: string | undefined;
      if (isBallerineConfigured()) {
        const [profile, user] = await Promise.all([
          prisma.driverProfile.findUnique({
            where: { id: driver.id },
            select: {
              ballerineWorkflowRuntimeId: true,
              documents: {
                select: { id: true, type: true, objectKey: true },
              },
            },
          }),
          prisma.user.findUnique({
            where: { id: driver.userId },
            select: {
              accountId: true,
              email: true,
              firstName: true,
              lastName: true,
            },
          }),
        ]);
        const submittedTypes = new Set(
          profile?.documents.map((item) => item.type)
        );
        const requiredTypes = [
          DriverDocumentType.GOVERNMENT_ID_FRONT,
          DriverDocumentType.GOVERNMENT_ID_BACK,
          DriverDocumentType.DRIVER_LICENSE,
          DriverDocumentType.SELFIE,
        ];
        if (
          profile &&
          user &&
          requiredTypes.every((requiredType) =>
            submittedTypes.has(requiredType)
          )
        ) {
          const expiresAt = Math.floor(Date.now() / 1000) + 15 * 60;
          const workflowInput: Parameters<typeof startBallerineWorkflow>[0] = {
            accountId: user.accountId,
            workflow: "individual" as const,
            entityData: {
              country: "AM",
              firstName: user.firstName,
              lastName: user.lastName,
              email: user.email,
              additionalInfo: {
                livenessRequirement: "3D",
                minimumFaceMatchScore: 0.92,
              },
            },
            documents: profile.documents.map((item) => ({
              id: item.id,
              category:
                item.type === DriverDocumentType.SELFIE
                  ? "biometric"
                  : item.type === DriverDocumentType.VEHICLE_REGISTRATION
                  ? "vehicle"
                  : "identification",
              type:
                item.type === DriverDocumentType.GOVERNMENT_ID_FRONT ||
                item.type === DriverDocumentType.GOVERNMENT_ID_BACK
                  ? "national_identity_card"
                  : item.type === DriverDocumentType.DRIVER_LICENSE
                  ? "drivers_license"
                  : item.type === DriverDocumentType.VEHICLE_REGISTRATION
                  ? "vehicle_registration"
                  : "selfie",
              issuer: { country: "AM" },
              issuingVersion: 1,
              version: 1,
              pages: [
                {
                  provider: "http",
                  uri: createBallerineDocumentUrl(
                    user.accountId,
                    item.id,
                    expiresAt
                  ),
                  type: storedDocumentFormat(item.objectKey),
                  data: "",
                  metadata: {
                    side: item.type.endsWith("_FRONT")
                      ? "front"
                      : item.type.endsWith("_BACK")
                      ? "back"
                      : "front",
                    pageNumber: "1",
                  },
                },
              ],
              properties: {},
            })),
          };
          if (profile.ballerineWorkflowRuntimeId) {
            workflowRuntimeId = profile.ballerineWorkflowRuntimeId;
            await updateBallerineWorkflowDocuments({
              ...workflowInput,
              workflowRuntimeId,
            });
          } else {
            workflowRuntimeId = await startBallerineWorkflow(workflowInput);
            await prisma.$transaction([
              prisma.driverProfile.update({
                where: { id: driver.id },
                data: { ballerineWorkflowRuntimeId: workflowRuntimeId },
              }),
            ]);
          }
        }
      }
      const submittedDriverDocuments = await prisma.driverDocument.findMany({
        where: { driverProfileId: driver.id },
        select: { type: true },
      });
      const submittedTypes = new Set(
        submittedDriverDocuments.map((item) => item.type)
      );
      const requiredTypes = [
        DriverDocumentType.GOVERNMENT_ID_FRONT,
        DriverDocumentType.GOVERNMENT_ID_BACK,
        DriverDocumentType.DRIVER_LICENSE,
        DriverDocumentType.SELFIE,
      ];
      if (
        requiredTypes.every((requiredType) => submittedTypes.has(requiredType))
      ) {
        await prisma.$transaction([
          prisma.driverProfile.update({
            where: { id: driver.id },
            data: {
              isVerified: false,
              isOnline: false,
              verificationStatus: VerificationStatus.PENDING_REVIEW,
              livenessStatus: LivenessStatus.PENDING,
            },
          }),
          prisma.user.update({
            where: { id: driver.userId },
            data: { verificationStatus: VerificationStatus.PENDING_REVIEW },
          }),
        ]);
      }
      return reply.code(workflowRuntimeId ? 202 : 201).send({
        document: stored,
        ...(workflowRuntimeId ? { workflowRuntimeId } : {}),
      });
    } finally {
      if (!persisted) await unlink(absolutePath);
    }
  });

  app.post(
    "/merchant-applications/:applicationId/documents",
    async (request, reply) => {
      const { applicationId } = applicationParams.parse(request.params);
      const merchant = await prisma.merchantProfile.findUnique({
        where: { id: applicationId },
        select: {
          id: true,
          userId: true,
          businessName: true,
          ballerineWorkflowRuntimeId: true,
          user: {
            select: {
              accountId: true,
              email: true,
              firstName: true,
              lastName: true,
            },
          },
        },
      });
      if (!merchant || merchant.userId !== request.user.sub) {
        throw new ApiError(
          404,
          "APPLICATION_NOT_FOUND",
          "Merchant application not found."
        );
      }
      let type: MerchantDocumentType | undefined;
      let document: Buffer | undefined;
      let mimeType: string | undefined;
      const registrationFields: {
        legalEntityType?: string;
        tin?: string;
        iban?: string;
        idramPhone?: string;
      } = {};
      for await (const part of request.parts()) {
        if (part.type === "file") {
          if (part.fieldname !== "document" || document) {
            throw new ApiError(
              400,
              "INVALID_DOCUMENT_UPLOAD",
              "Provide one document file."
            );
          }
          mimeType = part.mimetype.toLowerCase();
          try {
            document = await part.toBuffer();
          } catch (error) {
            if (
              typeof error === "object" &&
              error !== null &&
              "code" in error &&
              error.code === "FST_REQ_FILE_TOO_LARGE"
            ) {
              throw new ApiError(
                413,
                "DOCUMENT_TOO_LARGE",
                "Merchant documents must be 10 MB or smaller."
              );
            }
            throw error;
          }
        } else if (part.type === "field" && typeof part.value === "string") {
          if (part.fieldname === "type") {
            const parsedType = z.enum(MerchantDocumentType).safeParse(part.value);
            if (
              !parsedType.success ||
              !allowedMerchantDocumentTypes.has(parsedType.data)
            ) {
              throw new ApiError(
                400,
                "INVALID_DOCUMENT_TYPE",
                "Choose a supported merchant document type."
              );
            }
            type = parsedType.data;
          } else if (part.fieldname === "legalEntityType") {
            if (!/^(LLC|IE|SOLE_PROPRIETOR|OTHER)$/.test(part.value)) {
              throw new ApiError(400, "INVALID_FIELD", "Invalid legal entity type.");
            }
            registrationFields.legalEntityType = part.value;
          } else if (part.fieldname === "tin") {
            if (!/^\d{8}$/.test(part.value)) {
              throw new ApiError(400, "INVALID_FIELD", "TIN must be 8 digits.");
            }
            registrationFields.tin = part.value;
          } else if (part.fieldname === "iban") {
            if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(part.value)) {
              throw new ApiError(400, "INVALID_FIELD", "Invalid IBAN.");
            }
            registrationFields.iban = part.value;
          } else if (part.fieldname === "idramPhone") {
            if (!/^\+374\d{8}$/.test(part.value)) {
              throw new ApiError(400, "INVALID_FIELD", "Idram phone must be +374XXXXXXXX.");
            }
            registrationFields.idramPhone = part.value;
          } else {
            throw new ApiError(
              400,
              "INVALID_DOCUMENT_UPLOAD",
              "Upload fields are invalid."
            );
          }
        } else {
          throw new ApiError(
            400,
            "INVALID_DOCUMENT_UPLOAD",
            "Upload fields are invalid."
          );
        }
      }
      if (!type || !document || !mimeType || document.length === 0) {
        throw new ApiError(
          400,
          "INVALID_DOCUMENT_UPLOAD",
          "A document type and file are required."
        );
      }
      const format = documentFormat(document, mimeType);
      const sanitized = await sanitizeDocumentBuffer(document, format);
      const filename = `${randomUUID()}.${format}`;
      const directory = resolve(privateMerchantDocumentRoot, merchant.id);
      const absolutePath = join(directory, filename);
      await mkdir(directory, { recursive: true, mode: 0o700 });
      await writeFile(absolutePath, sanitized, { flag: "wx", mode: 0o600 });
      let persisted = false;
      try {
        const stored = await prisma.$transaction(async (tx) => {
          const merchantDocument = await tx.merchantDocument.create({
            data: {
              merchantProfileId: merchant.id,
              type,
              objectKey: `merchant-documents/${merchant.id}/${filename}`,
            },
            select: { id: true, type: true, status: true, submittedAt: true },
          });
          return merchantDocument;
        });
        persisted = true;
        const profileUpdate: Prisma.MerchantProfileUpdateInput = {};
        if (registrationFields.tin) {
          profileUpdate.taxRegistrationNumber = registrationFields.tin;
        }
        if (registrationFields.iban) {
          profileUpdate.bankIban = registrationFields.iban;
        }
        if (
          registrationFields.legalEntityType ||
          registrationFields.idramPhone
        ) {
          const current = await prisma.merchantProfile.findUnique({
            where: { id: merchant.id },
            select: { storeSettings: true },
          });
          const settings =
            typeof current?.storeSettings === "object" &&
            current.storeSettings !== null &&
            !Array.isArray(current.storeSettings)
              ? { ...(current.storeSettings as Record<string, unknown>) }
              : {};
          if (registrationFields.legalEntityType) {
            settings.legalEntityType = registrationFields.legalEntityType;
          }
          if (registrationFields.idramPhone) {
            settings.idramPhone = registrationFields.idramPhone;
          }
          profileUpdate.storeSettings =
            settings as Prisma.InputJsonValue;
        }
        if (Object.keys(profileUpdate).length > 0) {
          await prisma.merchantProfile.update({
            where: { id: merchant.id },
            data: profileUpdate,
          });
        }
        let workflowRuntimeId: string | undefined;
        const currentDocuments = await prisma.merchantDocument.findMany({
          where: { merchantProfileId: merchant.id },
          select: { id: true, type: true, objectKey: true },
        });
        const submittedTypes = new Set(
          currentDocuments.map((item) => item.type)
        );
        const requiredTypes = [
          MerchantDocumentType.BUSINESS_LICENSE,
          MerchantDocumentType.TAX_REGISTRATION,
          MerchantDocumentType.HEALTH_PERMIT,
          MerchantDocumentType.OWNER_ID,
        ];
        const submissionComplete = requiredTypes.every((requiredType) =>
          submittedTypes.has(requiredType)
        );
        if (isBallerineConfigured() && submissionComplete) {
          const expiresAt = Math.floor(Date.now() / 1000) + 15 * 60;
          const workflowInput = {
            accountId: merchant.user.accountId,
            workflow: "business" as const,
            entityData: {
              country: "AM",
              companyName: merchant.businessName,
              email: merchant.user.email,
              additionalInfo: {
                mainRepresentative: {
                  firstName: merchant.user.firstName,
                  lastName: merchant.user.lastName,
                  email: merchant.user.email,
                },
              },
            },
            documents: await Promise.all(
              currentDocuments.map((item) => ({
                id: item.id,
                category:
                  item.type === MerchantDocumentType.BUSINESS_LICENSE
                    ? "business_registration"
                    : item.type === MerchantDocumentType.OWNER_ID
                    ? "identification"
                    : item.type.toLowerCase(),
                type:
                  item.type === MerchantDocumentType.BUSINESS_LICENSE
                    ? "certificate_of_incorporation"
                    : item.type === MerchantDocumentType.TAX_REGISTRATION
                    ? "tax_registration_certificate"
                    : item.type === MerchantDocumentType.HEALTH_PERMIT
                    ? "health_permit"
                    : "national_identity_card",
                issuer: { country: "AM" },
                issuingVersion: 1,
                version: 1,
                pages: [
                  {
                    provider: "http" as const,
                    uri: createBallerineDocumentUrl(
                      merchant.user.accountId,
                      item.id,
                      expiresAt
                    ),
                    type: storedDocumentFormat(item.objectKey),
                    data: "",
                    metadata: { side: "front", pageNumber: "1" },
                  },
                ],
                properties: {},
              }))
            ),
          };
          if (merchant.ballerineWorkflowRuntimeId) {
            workflowRuntimeId = merchant.ballerineWorkflowRuntimeId;
            await updateBallerineWorkflowDocuments({
              ...workflowInput,
              workflowRuntimeId,
            });
          } else {
            workflowRuntimeId = await startBallerineWorkflow(workflowInput);
            await prisma.merchantProfile.update({
              where: { id: merchant.id },
              data: { ballerineWorkflowRuntimeId: workflowRuntimeId },
            });
          }
        }
        if (submissionComplete && workflowRuntimeId) {
          await prisma.$transaction([
            prisma.merchantProfile.update({
              where: { id: merchant.id },
              data: {
                isVerified: false,
                acceptsOrders: false,
                verificationStatus: VerificationStatus.PENDING_REVIEW,
              },
            }),
            prisma.user.update({
              where: { id: merchant.userId },
              data: { verificationStatus: VerificationStatus.PENDING_REVIEW },
            }),
          ]);
        }
        return reply.code(workflowRuntimeId ? 202 : 201).send({
          document: stored,
          ...(workflowRuntimeId ? { workflowRuntimeId } : {}),
        });
      } finally {
        if (!persisted) await unlink(absolutePath);
      }
    }
  );

  app.get("/applications/:applicationId/status", async (request) => {
    const { applicationId } = applicationParams.parse(request.params);
    const [driver, merchant] = await Promise.all([
      prisma.driverProfile.findUnique({
        where: { id: applicationId },
        select: {
          userId: true,
          user: { select: { accountId: true } },
          isVerified: true,
          verificationStatus: true,
          livenessStatus: true,
          documents: { select: { type: true, status: true } },
        },
      }),
      prisma.merchantProfile.findUnique({
        where: { id: applicationId },
        select: {
          userId: true,
          user: { select: { accountId: true } },
          isVerified: true,
          verificationStatus: true,
          documents: { select: { type: true, status: true } },
        },
      }),
    ]);
    const application = driver ?? merchant;
    if (!application || application.userId !== request.user.sub) {
      throw new ApiError(
        404,
        "APPLICATION_NOT_FOUND",
        "Verification application not found."
      );
    }

    const verificationStatus = application.verificationStatus;
    const approved = verificationStatus === VerificationStatus.VERIFIED;
    const rejected =
      verificationStatus === VerificationStatus.REJECTED ||
      (driver?.documents.some(
        (document) => document.status === DriverDocumentStatus.REJECTED
      ) ??
        merchant?.documents.some(
          (document) => document.status === MerchantDocumentStatus.REJECTED
        ) ??
        false);
    const submissionComplete = driver
      ? [
          DriverDocumentType.GOVERNMENT_ID_FRONT,
          DriverDocumentType.GOVERNMENT_ID_BACK,
          DriverDocumentType.DRIVER_LICENSE,
          DriverDocumentType.SELFIE,
        ].every((requiredType) =>
          driver.documents.some((document) => document.type === requiredType)
        )
      : [
          MerchantDocumentType.BUSINESS_LICENSE,
          MerchantDocumentType.TAX_REGISTRATION,
          MerchantDocumentType.HEALTH_PERMIT,
          MerchantDocumentType.OWNER_ID,
        ].every((requiredType) =>
          merchant!.documents.some((document) => document.type === requiredType)
        );
    const status = approved
      ? "approved"
      : rejected
      ? "rejected"
      : verificationStatus === VerificationStatus.PENDING_REVIEW &&
        submissionComplete
      ? "pending"
      : "not_started";
    const livenessPassed = driver?.livenessStatus === LivenessStatus.PASSED;

    return {
      applicationId,
      accountId: application.user.accountId,
      referenceId: applicationId,
      status,
      verificationStatus,
      livenessStatus: driver?.livenessStatus ?? LivenessStatus.NOT_STARTED,
      checks: {
        livenessPassed,
        documentsAuthentic: driver
          ? driver.documents.length > 0 &&
            driver.documents.every(
              (document) => document.status === DriverDocumentStatus.APPROVED
            )
          : merchant!.documents.length > 0 &&
            merchant!.documents.every(
              (document) => document.status === MerchantDocumentStatus.APPROVED
            ),
        faceMatchScore: null,
      },
    };
  });

  app.patch("/applications/:applicationId/review", async (request) => {
    if (!request.user.roles.includes(Role.ADMIN)) {
      throw new ApiError(403, "FORBIDDEN", "Administrator access is required.");
    }
    const { applicationId } = applicationParams.parse(request.params);
    const input = reviewSchema.parse(request.body);
    const [driver, merchant] = await Promise.all([
      prisma.driverProfile.findUnique({
        where: { id: applicationId },
        select: {
          id: true,
          userId: true,
          livenessStatus: true,
          documents: { select: { id: true, type: true } },
        },
      }),
      prisma.merchantProfile.findUnique({
        where: { id: applicationId },
        select: {
          id: true,
          userId: true,
          documents: { select: { id: true, type: true } },
        },
      }),
    ]);
    const application = driver ?? merchant;
    if (!application) {
      throw new ApiError(
        404,
        "APPLICATION_NOT_FOUND",
        "Verification application not found."
      );
    }
    const effectiveLiveness = input.livenessStatus ?? driver?.livenessStatus;
    if (input.status === VerificationStatus.VERIFIED) {
      if (driver) {
        const submittedTypes = new Set(
          driver.documents.map((document) => document.type)
        );
        if (
          !submittedTypes.has(DriverDocumentType.GOVERNMENT_ID_FRONT) ||
          !submittedTypes.has(DriverDocumentType.GOVERNMENT_ID_BACK) ||
          !submittedTypes.has(DriverDocumentType.DRIVER_LICENSE) ||
          !submittedTypes.has(DriverDocumentType.SELFIE) ||
          effectiveLiveness !== LivenessStatus.PASSED
        ) {
          throw new ApiError(
            409,
            "VERIFICATION_EVIDENCE_INCOMPLETE",
            "Driver approval requires both ID sides, a driving license, and passed liveness."
          );
        }
      } else if (
        !merchant!.documents.some(
          (document) => document.type === MerchantDocumentType.BUSINESS_LICENSE
        ) ||
        !merchant!.documents.some(
          (document) => document.type === MerchantDocumentType.HEALTH_PERMIT
        )
      ) {
        throw new ApiError(
          409,
          "VERIFICATION_EVIDENCE_INCOMPLETE",
          "Merchant approval requires a business license and health permit."
        );
      }
    }

    await prisma.$transaction(async (tx) => {
      if (driver) {
        await tx.driverProfile.update({
          where: { id: driver.id },
          data: {
            verificationStatus: input.status,
            isVerified: input.status === VerificationStatus.VERIFIED,
            ...(input.status !== VerificationStatus.VERIFIED
              ? { isOnline: false }
              : {}),
            ...(input.livenessStatus
              ? { livenessStatus: input.livenessStatus }
              : {}),
          },
        });
        await tx.driverDocument.updateMany({
          where: { driverProfileId: driver.id },
          data: {
            status:
              input.status === VerificationStatus.VERIFIED
                ? DriverDocumentStatus.APPROVED
                : input.status === VerificationStatus.REJECTED
                ? DriverDocumentStatus.REJECTED
                : DriverDocumentStatus.PENDING,
            reviewedAt:
              input.status === VerificationStatus.PENDING_REVIEW
                ? null
                : new Date(),
          },
        });
      } else if (merchant) {
        await tx.merchantProfile.update({
          where: { id: merchant.id },
          data: {
            verificationStatus: input.status,
            isVerified: input.status === VerificationStatus.VERIFIED,
            ...(input.status !== VerificationStatus.VERIFIED
              ? { acceptsOrders: false }
              : {}),
          },
        });
        await tx.merchantDocument.updateMany({
          where: { merchantProfileId: merchant.id },
          data: {
            status:
              input.status === VerificationStatus.VERIFIED
                ? MerchantDocumentStatus.APPROVED
                : input.status === VerificationStatus.REJECTED
                ? MerchantDocumentStatus.REJECTED
                : MerchantDocumentStatus.PENDING,
            reviewedAt:
              input.status === VerificationStatus.PENDING_REVIEW
                ? null
                : new Date(),
          },
        });
      }
      await tx.user.update({
        where: { id: application.userId },
        data: { verificationStatus: input.status },
      });
    });
    return {
      applicationId,
      verificationStatus: input.status,
      livenessStatus: effectiveLiveness ?? null,
    };
  });
}
